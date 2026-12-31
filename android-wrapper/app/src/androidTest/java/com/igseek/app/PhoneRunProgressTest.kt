package com.igseek.app

import android.graphics.Rect
import org.junit.Assert.*
import org.junit.Test

class PhoneRunProgressTest {
    private val prompt = "Что делает компилятор?"
    private fun row(s: String, path: String, resource: String? = null, actions: List<String> = emptyList()) =
        PhoneRow(s, if ("type" in actions) "EditText" else "TextView", actions, Rect(0,0,50,12), resource, path, null)
    private val input = row("Message", "/composer", "com.deepseek.chat:id/chat_input", listOf("type"))
    private val send = row("Send", "/send", "com.deepseek.chat:id/send", listOf("tap"))
    private val copy = row("Copy", "/copy", null, listOf("tap"))
    private val echo = row(prompt, "/latest/user")
    private val response = row("Он переводит программу.", "/latest/assistant", "com.deepseek.chat:id/assistant_message")
    private fun screen(vararg r: PhoneRow, w: Int=42) = PhoneScreen(w, r.toList())
    @Test fun fiveObservedTurnsNotFiveAcceptedClicks() {
        val p = PhoneRunProgress()
        assertEquals(5, PhoneRunProgress.target("Начни с ним диалог в 5 фраз"))
        assertEquals(5, PhoneRunProgress.target("Обменяйся с ним пятью фразами"))
        assertEquals(5, PhoneRunProgress.target("have a dialogue in five messages"))
        assertEquals(15, PhoneRunProgress.target("заведи диалог в пятнадцать фраз"))
        assertEquals(25, PhoneRunProgress.target("заведи диалог в двадцать пять фраз"))
        assertEquals(2, PhoneRunProgress.target("заведи диалог в 2 фразы на тему «пять фраз»"))
        assertEquals(0, PhoneRunProgress.target("заведи диалог в 5 фраз затем 9 фраз"))
        assertEquals(0, PhoneRunProgress.target("заведи диалог в несколько фраз"))
        repeat(5) { n ->
            val start = screen(input, send)
            val text = "Вопрос ${n + 1}?"
            val nextEcho = row(text, "/latest/user")
            val reply = row("Ответ ${n + 1}.", "/latest/assistant", "pkg:id/assistant_message")
            p.composed(start, input.path, text)
            assertFalse(p.owns(start, 0, "какой-то другой черновик"))
            assertTrue(p.owns(start, 0, text))
            p.dispatched(start)
            assertEquals("echo", p.awaiting); assertEquals(n, p.sent)
            p.observe(screen(nextEcho, input, send), 10)
            assertEquals("reply", p.awaiting); assertEquals(n+1, p.sent)
            p.observe(screen(nextEcho, reply, input, send), 200)
            p.observe(screen(nextEcho, reply, input, send), 2400)
            p.observe(screen(nextEcho, reply, input, send), 2700)
            assertEquals(n+1, p.replies); assertEquals("idle", p.awaiting)
        }
    }

    @Test fun blockedStreamingStaleAndForeignFramesAreNotAReply() {
        val p = PhoneRunProgress()
        val start = screen(response, input, send)
        p.composed(start, input.path, prompt)
        p.dispatched(start)
        p.observe(screen(echo, response, w = 88), 0)
        assertEquals(0, p.sent)
        p.observe(screen(echo, response, input, send), 0)
        p.observe(screen(echo, response, input, send), 5000)
        assertEquals(1, p.sent); assertEquals(0,p.replies) // same old text, not evidence
        val partial = row("Генерирую", "/a", "pkg:id/assistant_message")
        p.observe(screen(echo, partial, row("Stop generating","/stop"), input), 5500)
        p.observe(screen(echo, partial, row("Stop generating","/stop"), input), 9000)
        assertEquals(0, p.replies)
        val dots = screen(echo, row("…", "/thinking", "pkg:id/assistant_message"), copy, input)
        p.observe(dots, 9010); p.observe(dots, 12000)
        assertEquals(0, p.replies)
        val untrusted = row("Account details", "/toolbar/title")
        p.observe(screen(echo,untrusted,input,send), 12100)
        p.observe(screen(echo,untrusted,input,send), 14200)
        assertEquals(0, p.replies); assertNull(p.replyRow)
        val a = row("Первый абзац.", "/a/1", "pkg:id/assistant_message")
        val b = row("Второй абзац.", "/a/2", "pkg:id/assistant_message")
        val multiple = screen(echo,a,b,copy,input)
        p.observe(multiple, 14500); p.observe(multiple, 16500)
        assertEquals(1,p.replies); assertEquals(2,p.replyRow)
        p.observe(screen(row("Другая переписка", "/other"),input,w=90), 15000)
        assertNull(p.replyRow)
    }

    @Test fun identicalAnswersRequireADistinctNewBodyAfterTheLatestQuestion() {
        val p = PhoneRunProgress()
        val old = response.copy(label = "Венера")
        val start = screen(old, input, send)
        p.composed(start, input.path, prompt)
        p.dispatched(start)
        val moved = screen(echo, old, input)
        p.observe(moved, 50)
        p.observe(moved, 2200)
        assertEquals(0, p.replies)
        val another = screen(old, echo, old.copy(path = "/new/assistant"), copy, input)
        p.observe(another, 2400)
        p.observe(another, 3500)
        assertEquals(1, p.replies)
        assertEquals(2, p.replyRow)
        assertEquals("idle", p.awaiting)
    }

    @Test fun selectableMessagesNeedAnEchoAndStableReplyAcrossPolls() {
        val p = PhoneRunProgress()
        val start = screen(input, send)
        p.composed(start, input.path, prompt)
        p.dispatched(start)
        val message = echo.copy(actions = listOf("tap"))
        val ready = screen(message, response.copy(actions = listOf("tap")), copy, input)
        p.observe(ready, 100)
        p.observe(screen(input, response, copy), 1000)
        p.observe(ready, 1600)
        assertEquals(0, p.replies)
        p.observe(ready, 2600)
        assertEquals(1, p.sent)
        assertEquals(1, p.replies)
        assertTrue(screen(row("Загрузка…", "/p")).loading())
        assertFalse(screen(row("Loading", "/p"), input).loading())
    }

    @Test fun nativePacketIsBoundedAndNeverSendsOldText() {
        val p = PhoneRunProgress()
        val start = screen(input,send)
        p.composed(start,input.path,prompt)
        repeat(30) { p.record("compose", 3, "accepted") }
        val packet = p.json(true,null,null)
        assertEquals(8, packet.getJSONArray("trail").length())
        assertFalse(packet.toString().contains(prompt))
        p.waited(); assertEquals(1,p.waits)
        p.changed(); assertEquals(0,p.waits)
        p.dispatched(start)
        assertFalse(p.owns(start,0,prompt))
    }
}
