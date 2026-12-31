package com.igseek.app

import org.json.JSONArray
import org.json.JSONObject

/**
 * Per-run, memory-only evidence. An accepted click is not delivery; a loading indicator is not
 * a reply. This state never includes another thread/app, persists no screen and exports counters,
 * one current reply row id, and bounded operation/status tuples (no text or coordinates).
 */
internal class PhoneRunProgress {
    data class Attempt(val op: String, val id: Int, val outcome: String)
    var typed = 0
        private set
    var sent = 0
        private set
    var replies = 0
        private set
    var waits = 0
        private set
    var awaiting = "idle"
        private set
    var draft = ""
        private set
    var window = -1
        private set
    var replyRow: Int? = null
        private set
    private var draftPath = ""
    private var previousLabels = emptyMap<String,Int>()
    private var echoBefore = 0
    private var candidate = ""
    private var since = 0L
    private val trail = mutableListOf<Attempt>()
    private var verifiedReply = ""
    private var verifiedEcho = ""
    private var screenMarkers = emptySet<Pair<String,String>>()

    fun record(op: String, id: Int, outcome: String) {
        trail.add(Attempt(if (op == "compose") "type" else op, id, outcome))
        if (trail.size > 8) trail.removeAt(0)
    }

    fun changed() { waits = 0 }
    fun waited() { waits++; record("wait", -1, "accepted") }
    fun composed(screen: PhoneScreen, path: String, exact: String) {
        typed++
        draft = exact
        draftPath = path
        window = screen.window
        // New content/keyboard layout may change bounds; existing titles/messages must not be
        // substituted. Keep only a handful of local non-editor, non-button markers for this turn.
        screenMarkers = markers(screen)
        awaiting = "draft"
        waits = 0
    }

    private fun markers(screen: PhoneScreen) = screen.rows.asSequence()
        .filter { it.actions.isEmpty() && it.role.endsWith("TextView") && it.label != draft }
        .map { it.path to it.label }.take(8).toSet()

    fun owns(screen: PhoneScreen, field: Int, value: String?) =
        awaiting == "draft" && window == screen.window && screen.rows.getOrNull(field)?.path == draftPath &&
            value == draft && markers(screen).containsAll(screenMarkers)

    fun dispatched(screen: PhoneScreen) {
        check(awaiting == "draft")
        awaiting = "echo"
        previousLabels = screen.rows.filter(::isBubble).groupingBy { it.label }.eachCount()
        echoBefore = echoIds(screen).size
        candidate = ""; verifiedReply = ""; replyRow = null; waits = 0
    }

    private fun echoIds(screen: PhoneScreen) = screen.rows.indices.filter { i ->
        val r = screen.rows[i]
        r.label == draft && isBubble(r)
    }

    // Selectable text often advertises CLICK. Allow it only for a message
    // body, never an editor, button, list or toolbar action.
    private fun isBubble(row: PhoneRow): Boolean =
        (row.actions.isEmpty() || (row.actions == listOf("tap") &&
            (row.role == "TextView" || row.role == "View"))) && row.checked == null &&
            row.role !in setOf("Button", "ImageButton", "EditText", "ImageView") && !PhoneAction.isComposer(row)

    fun observe(screen: PhoneScreen, now: Long) {
        replyRow = null
        if (screen.window != window) { candidate = ""; return }
        if (awaiting == "idle") {
            if (verifiedReply.isNotEmpty()) {
                val anchor = screen.rows.indexOfLast { it.label == verifiedEcho && isBubble(it) }
                if (anchor >= 0) replyRow = screen.rows.indices.singleOrNull { it > anchor && screen.rows[it].label == verifiedReply }
            }
            return
        }
        if (awaiting != "echo" && awaiting != "reply") return
        val echoes = echoIds(screen)
        if (awaiting == "echo") {
            if (echoes.size <= echoBefore) return
            sent++; awaiting = "reply"; waits = 0
        }
        // Keep the new echo as an anchor. A switched thread, a receipt icon, a duplicate old
        // reply, a typing placeholder or an unrelated changed toolbar cannot acknowledge a turn.
        val echo = echoes.lastOrNull() ?: run { candidate = ""; return }
        val rows = screen.rows
        if (rows.any { streaming.matches(it.label) }) { candidate = ""; return }
        // Prefer a message body identified by a response-role id or adjacent speaker label.
        // Unmarked chat UIs are accepted only with an adjacent per-response action (copy/read
        // aloud) *after* the new echoed message. Never treat arbitrary layout text as an answer.
        // Two distinct questions can have the same answer. If the label was
        // present before dispatch, require all old occurrences ABOVE the new
        // echo as well as the new, independently evidenced body below it.
        val beforeEcho = rows.take(echo).filter(::isBubble).groupingBy { it.label }.eachCount()
        val evidence = (echo + 1 until rows.size).filter { i ->
            val r = rows[i]
            val id = r.viewId.orEmpty().substringAfterLast('/')
            isBubble(r) && r.label.any { it.isLetterOrDigit() } && (beforeEcho[r.label] ?: 0) >= (previousLabels[r.label] ?: 0) &&
                r.label != draft && !role.matches(r.label) && !chrome.matches(r.label) &&
                (responseId.containsMatchIn(id) || role.matches(rows.getOrNull(i - 1)?.label.orEmpty()) ||
                    (i + 1..minOf(i + 2, rows.lastIndex)).any { j ->
                        rows[j].actions.contains("tap") && responseAction.matches(rows[j].label)
                    })
        }
        val bodies = evidence.distinctBy { rows[it].label }
        if (bodies.isEmpty()) { candidate = ""; return }
        // Some renderers expose a reply as several TextViews. Group only adjacent pieces (or
        // text pieces separated by non-interactive wrappers) in one evidenced response.
        if (bodies.size > 1 && (bodies.last() - bodies.first() > 14 ||
            (bodies.first() until bodies.last()).any { i ->
                rows[i].actions.isNotEmpty() || role.matches(rows[i].label)
            })) { candidate = ""; return }
        val only = bodies.last()
        val key = bodies.joinToString("\u0001") { rows[it].label }
        val hasReady = (only + 1..minOf(only + 4, rows.lastIndex)).any { j ->
            "tap" in rows[j].actions && responseAction.matches(rows[j].label)
        }
        // Row labels are capped at 140 characters. With no completion affordance the rest of
        // a long reply could still be changing beyond that cut; do not infer completion then.
        if (bodies.any { rows[it].label.length >= 140 } && !hasReady) { candidate = ""; return }
        if (candidate != key) { candidate = key; since = now; return }
        if (now - since < (if (hasReady) 850L else 1600L)) return
        replies++; verifiedEcho = draft; verifiedReply = rows[only].label; replyRow = only; awaiting = "idle"
        draft = ""; draftPath = ""; previousLabels = emptyMap(); waits = 0
    }

    fun json(canCompose: Boolean, composerId: Int?, sendId: Int?) = JSONObject().put("v", 1)
        .put("typed", typed).put("sent", sent).put("replies", replies).put("waits", waits)
        .put("awaiting", awaiting).put("canCompose", canCompose)
        .put("trail", JSONArray().also { arr -> trail.forEach {
            arr.put(JSONObject().put("op", it.op).put("id", it.id).put("outcome", it.outcome))
        } }).apply {
            composerId?.let { put("composerId", it) }
            sendId?.let { put("sendId", it) }
            if (canCompose) replyRow?.let { put("replyRow", it) }
        }

    companion object {
        private val streaming = Regex("""(?:stop(?: generating| generation| response)?|остановить(?: генерацию| ответ)?|генерация(?: ответа)?|печатает[.…]*|thinking[.…]*|размышляет[.…]*)""", RegexOption.IGNORE_CASE)
        private val responseId = Regex("""(?:^|_)(?:assistant|model|bot|response|answer)(?:_(?:message|text|body|content|response))*$""", RegexOption.IGNORE_CASE)
        private val role = Regex("""(?:assistant|ассистент|deepseek|chatgpt|claude)\s*[:：]?""", RegexOption.IGNORE_CASE)
        private val responseAction = Regex("""(?:copy(?: message| response)?|read aloud|скопировать(?: ответ| сообщение)?|копировать(?: ответ| сообщение)?|прочитать вслух)""", RegexOption.IGNORE_CASE)
        private val chrome = Regex("""(?:new chat|новый чат|send|отправить|копировать|copy|regenerate|поделиться|share|сегодня|today|retry|повторить|loading[.…]*|загрузка[.…]*|ошибка(?: сети)?|ошибка генерации|network error|error|thinking[.…]*|\d{1,2}:\d{2})""", RegexOption.IGNORE_CASE)
        private val words = mapOf("одну" to 1,"одной" to 1,"один" to 1,"одна" to 1,"одно" to 1,"две" to 2,"два" to 2,"двух" to 2,"три" to 3,"трёх" to 3,"трех" to 3,
            "четыре" to 4,"четырёх" to 4,"четырех" to 4,"пять" to 5,"пяти" to 5,"пятью" to 5,"шесть" to 6,"шести" to 6,"семь" to 7,"семи" to 7,
            "восемь" to 8,"восьми" to 8,"девять" to 9,"девяти" to 9,"десять" to 10,"десяти" to 10,
            "одиннадцать" to 11, "двенадцать" to 12, "тринадцать" to 13, "четырнадцать" to 14,
            "пятнадцать" to 15, "шестнадцать" to 16, "семнадцать" to 17, "восемнадцать" to 18, "девятнадцать" to 19, "двадцать" to 20,
            "eleven" to 11, "twelve" to 12, "thirteen" to 13, "fourteen" to 14, "fifteen" to 15,
            "sixteen" to 16, "seventeen" to 17, "eighteen" to 18, "nineteen" to 19, "twenty" to 20, "thirty" to 30, "forty" to 40, "fifty" to 50, "тридцать" to 30, "сорок" to 40, "пятьдесят" to 50, "сто" to 100,
            "one" to 1,"two" to 2,"three" to 3,"four" to 4,"five" to 5,"six" to 6,"seven" to 7,"eight" to 8,"nine" to 9,"ten" to 10)
        private val unit = """(?:фраз[а-яё]*|сообщени[а-яё]*|реплик[а-яё]*|ответ[а-яё]*|обмен[а-яё]*|ход(?:а|ов)?|вопрос[а-яё]*|раз(?:а|ов)?|questions?|times?|turns?|phrases?|messages?|exchanges?|rounds?)"""
        private val number = """(?:\d+|""" + words.keys.sortedByDescending { it.length }.joinToString("|") + ")"
        private val count = Regex("""(?:^|[\s,:;-])(""" + number + """(?:[ -]+""" + number +
            """){0,3})[\s-]+""" + unit + """(?=$|[\s,.!?;-])""", RegexOption.IGNORE_CASE)
        private val quoted = Regex("""«[^»]*(?:»|$)|"[^"]*(?:"|$)|“[^”]*(?:”|$)|`[^`]*(?:`|$)""")
        fun target(goal: String): Int {
            val text = quoted.replace(goal.lineSequence().first().lowercase(java.util.Locale.ROOT)) { " ".repeat(it.value.length) }
            val matches = count.findAll(text).toList()
            if (matches.size > 1) return 0
            val value = matches.singleOrNull()?.groupValues?.get(1)
            if (value != null) {
                val nums = value.split(Regex("[ -]+")).map { words[it] ?: it.toIntOrNull() ?: return 0 }
                return when {
                    nums.size == 1 -> nums[0]
                    nums.size == 2 && nums[0] >= 20 && nums[0] % 10 == 0 && nums[1] in 1..9 -> nums[0]+nums[1]
                    else -> 0
                }
            }
            return if (Regex("""(?:^|\s)(?:в|на|из|for|in) [\p{L}\d -]{1,28} """+unit+"""(?=$|[\s,.!?;-])""",
                RegexOption.IGNORE_CASE).containsMatchIn(text)) 0 else 1
        }
    }
}
