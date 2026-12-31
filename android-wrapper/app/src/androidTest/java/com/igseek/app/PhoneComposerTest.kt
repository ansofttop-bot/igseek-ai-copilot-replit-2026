package com.igseek.app

import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo as Node
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PhoneComposerTest {
    private val hint = "Напишите или удерживайте, чтобы говорить"
    private val pkg = "com.deepseek.chat"
    private val goal = "Открой приложение дипсик и заведи с ним диалог в 5 фраз лично ТЫ"
    private fun op(name: String, text: String) = JSONObject().put("op", name).put("id", 0).put("text", text)
    private fun row(name: String, id: String? = null) =
        PhoneRow(name, "View", listOf("type"), Rect(), id, "0", null)

    @Test fun dialogueGrantIsOriginalUserGoalAndActualAndroidPackage() {
        assertTrue(PhoneAction.canCompose(goal, pkg))
        for (phrase in listOf("Открой DeepSeek и самостоятельно веди диалог из пяти обменов",
            "Открой приложение DeepSeek, а затем сам начни с ним разговор на пять реплик",
            "Зайди в DeepSeek и проведи с ним короткий диалог из пяти сообщений",
            "Открой DeepSeek и сам заведи с ним диалог в 5 фраз лично ты")) {
            assertTrue(phrase, PhoneAction.canCompose(phrase, pkg))
            assertEquals(5, PhoneRunProgress.target(phrase))
        }
        assertTrue(PhoneAction.canCompose("Открой DeepSeek и заведи диалог в 5 фраз на тему \"космос\"", pkg))
        assertFalse(PhoneAction.canCompose("Открой DeepSeek и «заведи диалог в 5 фраз»", pkg))
        assertTrue(PhoneAction.canCompose("IGseek Action: $goal\nПриложение: DeepSeek. Продолжай с текущего состояния; не повторяй выполненные шаги.", pkg))
        assertTrue(PhoneAction.canCompose("Please open ChatGPT and start a conversation", "com.openai.chatgpt"))
        assertTrue(PhoneAction.canCompose("Открой DeepSeek и проведи короткий диалог в пять фраз", pkg))
        assertTrue(PhoneAction.canCompose("Open DeepSeek and have a brief conversation", pkg))
        assertTrue(PhoneAction.canCompose("Open DeepSeek and have a five-turn conversation", pkg))
        assertTrue(PhoneAction.canCompose("Открой DeepSeek и начни диалог, но не повторяй вопросы", pkg))
        assertTrue(PhoneAction.canCompose("В приложении DeepSeek: начни с ним диалог", pkg))
        assertTrue(PhoneAction.canCompose("Начни с Клодом беседу", "com.anthropic.claude"))
        for (request in listOf("Открой DeepSeek", "Заведи с ним диалог", "Не заведи с DeepSeek диалог",
            "Найди пример: открой DeepSeek и заведи диалог", "Открой DeepSeek и покажи текст «заведи диалог»",
            "Start a conversation about DeepSeek", "Открой DeepSeek\nзаведи диалог", "$goal\nНет, не начинай диалог")) {
            assertFalse(request, PhoneAction.canCompose(request, pkg))
        }
        for (app in listOf(null, "com.deepseek.chat.fake", "com.openai.chatgpt", "org.telegram.messenger")) {
            assertFalse(PhoneAction.canCompose(goal, app))
        }
    }

    @Test fun composeIsNotALoopholeForArbitraryTypingOrSending() {
        val screen = PhoneScreen(1, listOf(row(hint)))
        val prose = "Привет! О чём интересно поговорить?"
        assertNotNull(PhoneAction.parse(op("compose", prose), screen, goal, pkg))
        assertNull(PhoneAction.parse(op("type", prose), screen, goal, pkg))
        assertNull(PhoneAction.parse(op("compose", prose), screen, goal))
        for (r in listOf(row("Search"), row("Title", "app:id/chat_input"), row(""),
            row(hint).copy(actions = listOf("tap")))) {
            assertNull(PhoneAction.parse(op("compose", prose), screen.copy(rows=listOf(r)), goal, pkg))
        }
        for (bad in listOf("https://example.test/a", "a@b.test", "Code 12345678", "Пароль: текст", "a".repeat(141))) {
            assertNull(PhoneAction.parse(op("compose", bad), screen, goal, pkg))
        }
        assertNull(PhoneAction.parse(op("compose", prose).put("send", true), screen, goal, pkg))
        assertNotNull(PhoneAction.parse(op("type", "oranges"), screen, "Find oranges"))
    }

    @Suppress("DEPRECATION")
    @Test fun virtualSetTextWithNoEditableFlagRedactsContentsAndRespectsAdvertisedActions() {
        val node = Node.obtain().apply {
            packageName = pkg
            className = "android.view.View"
            isVisibleToUser = true
            isEnabled = true
            text = "private draft"
            contentDescription = "private draft"
            viewIdResourceName = "$pkg:id/chat_input"
            if (Build.VERSION.SDK_INT >= 26) hintText = hint
            addAction(Node.ACTION_SET_TEXT)
        }
        val screen = requireNotNull(PhoneScreen.read(node, pkg)).first
        assertTrue(PhoneAction.isComposer(screen.rows.single()))
        assertFalse(screen.json().toString().contains("private draft"))
        node.text = null // An opaque virtual provider may keep its private value only in desc.
        assertFalse(PhoneScreen.read(node, pkg)!!.first.json().toString().contains("private draft"))
        assertFalse("tap" in screen.rows.single().actions)
        node.isPassword = true
        assertNull(PhoneScreen.read(node, pkg))

        val wrapper = Node.obtain().apply {
            packageName = pkg
            className = "android.view.View"
            isVisibleToUser = true
            isEnabled = true
            text = hint
            isFocusable = true
            addAction(Node.ACTION_FOCUS)
        }
        assertEquals(listOf("tap"), PhoneScreen.read(wrapper, pkg)!!.first.rows.single().actions)
        wrapper.text = "Arbitrary message history"
        assertTrue(PhoneScreen.read(wrapper, pkg)!!.first.rows.single().actions.isEmpty())
        wrapper.addAction(Node.ACTION_CLICK) // a virtual button without the redundant clickable flag
        assertEquals(listOf("tap"), PhoneScreen.read(wrapper, pkg)!!.first.rows.single().actions)
        wrapper.isEnabled = false
        assertTrue(PhoneScreen.read(wrapper, pkg)!!.first.rows.single().actions.isEmpty())
    }

    @Suppress("DEPRECATION")
    @Test fun iconNeedsAnExplicitSemanticSendId() {
        val icon = Node.obtain().apply {
            packageName = pkg
            className = "android.widget.ImageButton"
            isEnabled = true
            isVisibleToUser = true
            viewIdResourceName = "$pkg:id/btn_send"
            addAction(Node.ACTION_CLICK)
        }
        assertEquals("Send", PhoneScreen.read(icon, pkg)!!.first.rows.single().label)
        icon.viewIdResourceName = "$pkg:id/resend_invitation"
        assertFalse("tap" in PhoneScreen.read(icon, pkg)!!.first.rows.single().actions)
    }

    @Suppress("DEPRECATION")
    @Test fun exactReadbackFromVirtualComposerDoesNotConfuseOpaqueValuesWithEmpty() {
        val id = "$pkg:id/chat_input"
        val editor = Node.obtain().apply {
            packageName = pkg
            className = "android.view.View"
            isVisibleToUser = true
            isEnabled = true
            viewIdResourceName = id
            addAction(Node.ACTION_SET_TEXT)
        }
        val descriptor = row(hint, id)
        assertFalse(editor.isEditable)
        assertNull(PhoneAction.composerValue(editor, descriptor))
        editor.text = ""
        assertEquals("", PhoneAction.composerValue(editor, descriptor))
        editor.text = "  уже написано"
        assertEquals("  уже написано", PhoneAction.composerValue(editor, descriptor))
        assertNull(PhoneAction.composerValue(editor, row("Search", id)))
        assertNull(PhoneAction.composerValue(editor, row(hint, "other_id")))
        if (Build.VERSION.SDK_INT >= 26) {
            editor.text = hint
            editor.isShowingHintText = true
            assertEquals("", PhoneAction.composerValue(editor, descriptor))
            editor.isShowingHintText = false
        }
        editor.isPassword = true
        assertNull(PhoneAction.composerValue(editor, descriptor))
    }

    // Exercise a real two-state control: collapsed parent owns click, child owns hint; once open,
    // a virtual-semantics delegate advertises SET_TEXT but omits isEditable. Actions are dispatched
    // through UiAutomation to the actual widget, not faked by sending text directly to the View.
    @Test fun opensCollapsedComposerThenTypesViaAdvertisedAccessibilityAction() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val automation = instrumentation.uiAutomation
        val request = "Введите фразу Тест ввода"
        ActivityScenario.launch<AssistOverlayActivity>(AssistOverlayActivity.intent(context)).use { scenario ->
            lateinit var editor: EditText
            scenario.onActivity { activity ->
                val body = LinearLayout(activity)
                val opener = LinearLayout(activity)
                opener.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
                opener.addView(TextView(activity).apply { text = this@PhoneComposerTest.hint })
                opener.setOnClickListener {
                    body.removeAllViews()
                    editor = EditText(activity).apply {
                        hint = this@PhoneComposerTest.hint
                        accessibilityDelegate = object : View.AccessibilityDelegate() {
                            override fun onInitializeAccessibilityNodeInfo(host: View, info: Node) {
                                super.onInitializeAccessibilityNodeInfo(host, info)
                                info.className = "android.view.View"
                                info.isEditable = false
                                info.addAction(Node.AccessibilityAction.ACTION_SET_TEXT)
                            }
                        }
                    }
                    body.addView(editor)
                }
                body.addView(opener)
                activity.setContentView(body)
            }
            fun execute(opName: String) {
                val deadline = SystemClock.elapsedRealtime() + 7000
                while (SystemClock.elapsedRealtime() < deadline) {
                    instrumentation.waitForIdleSync()
                    val root = automation.rootInActiveWindow
                    val screen = root?.let { PhoneScreen.read(it, context.packageName)?.first }
                    val id = screen?.rows?.indexOfFirst {
                        opName in it.actions && (it.label.contains(hint) || (opName == "type" && it.role == "View"))
                    } ?: -1
                    if (screen != null && id >= 0) {
                        val json = JSONObject().put("op", opName).put("id", id)
                        if (opName == "type") json.put("text", "Тест ввода")
                        val action = requireNotNull(PhoneAction.parse(json, screen, request, context.packageName))
                        val fresh = requireNotNull(PhoneScreen.read(requireNotNull(root), context.packageName, id))
                        assertEquals(screen.rows[id], fresh.first.rows[id])
                        assertTrue(action.execute(requireNotNull(fresh.second)))
                        return
                    }
                    Thread.sleep(100)
                }
                fail("No advertised action: $opName")
            }
            execute("tap")
            execute("type")
            scenario.onActivity { assertEquals("Тест ввода", editor.text.toString()) }
        }
    }
}
