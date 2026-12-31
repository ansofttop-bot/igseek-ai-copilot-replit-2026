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

    // Exercise real widgets in our own disposable activity. This tests Android
    // input, echo and completion semantics without impersonating an AI package.
    @Test fun fiveEditsAndDelayedVisibleReceiptsOnAndroidWidgets() {
        val inst = InstrumentationRegistry.getInstrumentation()
        val ctx = inst.targetContext
        val automation = inst.uiAutomation
        val progress = PhoneRunProgress()
        val delivered = mutableListOf<String>()
        ActivityScenario.launch<AssistOverlayActivity>(AssistOverlayActivity.intent(ctx)).use { scenario ->
            scenario.onActivity { activity ->
                val root = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
                val editor = EditText(activity).apply { hint = "Message"; showSoftInputOnFocus = false }
                val echo = TextView(activity)
                val role = TextView(activity).apply { text = "Assistant" }
                val answer = TextView(activity)
                val send = android.widget.Button(activity).apply {
                    text = "Send"; isAllCaps = false
                    setOnClickListener {
                        val message = editor.text.toString()
                        delivered.add(message)
                        echo.text = message
                        editor.setText("")
                        answer.text = "Thinking…"
                        answer.postDelayed({ answer.text = "Observed reply " + delivered.size }, 300L)
                    }
                }
                listOf(echo, role, answer, editor, send).forEach { root.addView(it) }
                activity.setContentView(root)
            }
            fun snapshot(): PhoneScreen? = automation.rootInActiveWindow?.let { PhoneScreen.read(it, ctx.packageName)?.first }
            fun waitScreen(check: (PhoneScreen) -> Boolean): PhoneScreen {
                val end = SystemClock.elapsedRealtime() + 6000
                while (SystemClock.elapsedRealtime() < end) {
                    val f = snapshot()
                    if (f != null && check(f)) return f
                    Thread.sleep(100)
                }
                error("No verified widget transition at turn " + progress.replies + " phase " + progress.awaiting)
            }
            fun node(id: Int) = requireNotNull(PhoneScreen.read(requireNotNull(automation.rootInActiveWindow), ctx.packageName, id)?.second)
            repeat(5) { n ->
                val expected = "Question number " + (n + 1)
                val before = waitScreen { s -> s.rows.any { PhoneAction.isComposer(it) } }
                val id = before.rows.indexOfFirst { PhoneAction.isComposer(it) }
                val field = node(id)
                assertEquals("", PhoneAction.composerValue(field, before.rows[id]))
                val type = requireNotNull(PhoneAction.parse(op("type", expected).put("id", id), before,
                    "Type $expected", ctx.packageName))
                assertTrue(type.execute(field))
                val after = waitScreen { s ->
                    val i = s.rows.indexOfFirst { PhoneAction.isComposer(it) }
                    i >= 0 && PhoneAction.composerValue(node(i), s.rows[i]) == expected
                }
                val inputId = after.rows.indexOfFirst { PhoneAction.isComposer(it) }
                assertFalse(after.json().toString().contains(expected))
                progress.composed(after, after.rows[inputId].path, expected)
                assertTrue(progress.owns(after, inputId, PhoneAction.composerValue(node(inputId), after.rows[inputId])))
                val button = after.rows.indexOfFirst { it.label.equals("Send", true) && "tap" in it.actions }
                assertTrue(button >= 0)
                assertTrue(PhoneAction("tap", button, "").execute(node(button)))
                progress.dispatched(after)
                waitScreen { s ->
                    progress.observe(s, SystemClock.elapsedRealtime())
                    progress.replies == n + 1
                }
                assertEquals(n+1, progress.sent)
                assertEquals("idle",progress.awaiting)
            }
            scenario.onActivity { assertEquals((1..5).map { "Question number $it" },delivered) }
        }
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
