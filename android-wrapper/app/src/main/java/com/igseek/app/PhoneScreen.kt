package com.igseek.app

import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.view.accessibility.AccessibilityNodeInfo as Node
import org.json.JSONArray
import org.json.JSONObject

internal fun Node.isAccessibilitySensitive() =
    (Build.VERSION.SDK_INT >= 34 && isAccessibilityDataSensitive) ||
        PhoneScreen.sensitive(inputType, PhoneScreen.clean(viewIdResourceName) + " " + PhoneScreen.clean(contentDescription))

/** A node id has meaning in exactly one reviewed window. No coordinates or arbitrary Intents. */
internal data class PhoneRow(
    val label: String, val role: String, val actions: List<String>,
    val bounds: Rect, val viewId: String?, val path: String, val checked: Boolean?
) {
    fun json(id: Int) = JSONObject().put("id", id).put("label", label)
        .put("role", role).put("actions", JSONArray(actions)).apply {
            checked?.let { put("checked", it) }
        }

    fun describe() = label + if (checked == null) "" else if (checked) " [✓]" else " [ ]"
}

internal data class PhoneScreen(val window: Int, val rows: List<PhoneRow>, val visual: Rect? = null) {
    fun json() = JSONArray().also { out -> rows.forEachIndexed { id, row -> out.put(row.json(id).apply {
        if (visual != null) put("box",JSONArray(listOf(row.bounds.left,row.bounds.top,row.bounds.right,row.bounds.bottom)))
    }) } }
    fun loading(): Boolean = rows.any { it.role == "ProgressBar" || loadingLabel.matches(it.label) } &&
        rows.none { "type" in it.actions || (it.actions.contains("tap") && !navigation.matches(it.label)) }
    fun preview() = rows.mapIndexed { i, row -> "${i + 1}. ${row.describe()}" }.joinToString("\n")

    companion object {
        private val loadingLabel = Regex("""(?:loading|please wait|загрузка|загружаю|подождите|обновление)[.… ]*""", RegexOption.IGNORE_CASE)
        private val navigation = Regex("""(?:back|navigate up|назад|вернуться|cancel|отмена)""", RegexOption.IGNORE_CASE)
        private val privateText = Regex(
            """password|passcode|парол|пин[- ]?код|\bpin\b|\botp\b|verification code|one.time code|код (из|входа|доступа|подтверждения)|одноразов|cvv|cvc|seed phrase|секретн.{0,6}ключ|\b(?:\d[ -]?){13,19}\b""",
            RegexOption.IGNORE_CASE
        )
        private val manual = Regex(
            """оплат|плат[её]ж|перевести деньги|подтвердить|разрешить|удалить|купить|оформить заказ|\b(pay|purchase|allow|confirm|delete|buy|transfer)\b""",
            RegexOption.IGNORE_CASE
        )

        private val spacing = Regex("""[\p{C}\s]+""")
        fun clean(value: CharSequence?) = value?.toString().orEmpty()
            .replace(spacing, " ").trim().take(140)

        fun sensitive(inputType: Int, label: String): Boolean {
            val kind = inputType and (InputType.TYPE_MASK_CLASS or InputType.TYPE_MASK_VARIATION)
            return kind == (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD) ||
                kind == (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD) ||
                kind == (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) ||
                kind == (InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD) ||
                privateText.containsMatchIn(label)
        }

        // Treat Android's advertised accessibility actions as capabilities. Compose/WebView can
        // expose ACTION_SET_TEXT without isEditable, or ACTION_CLICK only on a wrapper.
        internal val promptHint = Regex(
            """(?iu)^(?:message(?: (?:deepseek|chatgpt|claude))?|(?:ask|message) (?:anything|deepseek|chatgpt|claude)|(?:type|write|enter|send) (?:a |your )?(?:message|prompt)|type (?:or hold(?: to (?:talk|speak))?|to chat)|(?:напишите|написать|введите|отправьте) (?:или удерживайте(?:,? чтобы говорить)?|сообщение|запрос)|спроси(?:те|ть)? (?:что угодно|deepseek|chatgpt|claude)|(?:напишите|введите) (?:сво[её] )?сообщение(?: или удерживайте,? чтобы говорить)?|напиши(?:те)? (?:вопрос|что-нибудь)|(?:write|type|enter) (?:a |your )?message or hold(?: to (?:talk|speak))?|сообщение|reply|ответить)[\s.!?…:]*$"""
        )
        internal val composerId = Regex(
            """(?i)(?:^|[/._-])(?:chat[_-]?(?:input|composer|edit(?:or|text)?)|message[_-]?(?:input|composer|edit(?:or|text)?)|(?:input|edit)[_-]?message|prompt[_-]?(?:text(?:area)?|input|editor)|composer)(?=$|[/._-])"""
        )
        private val explicitSend = Regex("""(?i)^(?:(?:chat|message|prompt)[_-]?)?(?:btn[_-]?)?send(?:[_-]?(?:message|prompt|button|btn|icon)){0,2}$""")
        private val otherField = Regex(
            """(?iu)search|поиск|найти|получател|адресат|recipient|e-?mail|почт|телефон|username|имя пользовател|заголов|переимен|rename|title|feedback|отзыв|названи|account|аккаунт|профил|profile|настройк|settings|login|sign.?in|log.?in"""
        )
        internal fun otherFieldMetadata(text: String) = otherField.containsMatchIn(text)
        internal fun composerLabel(label: String, id: String?) =
            !otherField.containsMatchIn(label + " " + id.orEmpty()) &&
                (label.split(" · ").any { promptHint.matches(it.trim()) } || composerId.containsMatchIn(id.orEmpty()))

        // Only called locally on review, on sharing, and immediately before each step. Work on
        // node references and safe labels only. Never copy a field's value to a row or ancestor.
        fun read(root: Node, pkg: String, target: Int = -1, allowEmpty:Boolean = false): Pair<PhoneScreen, Node?>? {
            if (root.packageName?.toString() != pkg) return null
            val rows = mutableListOf<PhoneRow>()
            val nodes = mutableListOf<Node>()
            val focusOnly = mutableSetOf<Int>()
            var visited = 0
            var blocked = false
            fun visit(node: Node, path: String, depth: Int, parentButton: Int?, insideEditor: Boolean,
                      composerParent: Int) {
                if (allowEmpty && (depth>32 || node.childCount>100 || node.packageName?.toString()!=pkg ||
                        node.windowId!=root.windowId)) blocked=true
                if (blocked || depth > 32 || ++visited > 480 ||
                    node.packageName?.toString() != pkg || node.windowId != root.windowId) return
                var button = parentButton
                var protectDescendants = insideEditor
                var composerContext = composerParent
                if (node.isVisibleToUser) {
                    if (node.isPassword || node.isAccessibilitySensitive()) {
                        blocked = true
                        return
                    }
                    val role = clean(node.className).substringAfterLast('.').take(40).ifEmpty { "View" }
                    val supported = node.actionList.map { it.id }
                    val editor = node.isEditable || Node.ACTION_SET_TEXT in supported ||
                        role.endsWith("EditText", true) || role.endsWith("TextField", true)
                    if (allowEmpty && editor) { blocked=true;return }
                    val hint = if (Build.VERSION.SDK_INT >= 26) clean(node.hintText) else ""
                    val showingHint = Build.VERSION.SDK_INT >= 26 && node.isShowingHintText
                    val desc = clean(node.contentDescription)
                    val rawId = node.viewIdResourceName
                    if (sensitive(node.inputType, "$desc $hint ${rawId.orEmpty()}")) {
                        blocked = true
                        return
                    }
                    val label = when {
                        insideEditor && !editor -> "" // Nested text can mirror a draft or typed value.
                        editor -> {
                            // A custom virtual editor can repeat the *value* in its description.
                            // Use an OS-marked hint or stable semantic name; never blindly export it.
                            val safeDesc = when {
                                promptHint.matches(desc) -> "Message"
                                desc.equals("Search", true) || desc.equals("Поиск", true) -> "Search"
                                else -> ""
                            }
                            listOf(safeDesc, hint.ifBlank { if (showingHint) clean(node.text) else "" })
                                .filter { it.isNotBlank() }.distinct().joinToString(" · ").take(140)
                                .ifBlank { if (composerContext > 0 || composerLabel("", rawId)) "Message" else "" }
                        }
                        else -> listOf(desc, clean(node.text)).filter { it.isNotBlank() }.distinct()
                            .joinToString(" · ").take(140).ifBlank {
                                // Expose an otherwise unlabelled icon only when the app itself
                                // names a leaf send button. Never infer it from its position.
                                if (node.childCount == 0 && Node.ACTION_CLICK in supported &&
                                    explicitSend.matches(rawId.orEmpty().substringAfterLast('/'))) "Send" else ""
                            }
                    }
                    if (sensitive(node.inputType, label + " " + rawId.orEmpty())) {
                        blocked = true
                        return
                    }
                    val actions = mutableListOf<String>()
                    val focus = node.isFocusable && !node.isFocused && Node.ACTION_FOCUS in supported
                    if (node.isEnabled && (!insideEditor || editor)) {
                        if (Node.ACTION_CLICK in supported || focus) actions.add("tap")
                        if (Node.ACTION_SET_TEXT in supported) actions.add("type")
                        if (Node.ACTION_SCROLL_FORWARD in supported) actions.add("forward")
                        if (Node.ACTION_SCROLL_BACKWARD in supported) actions.add("backward")
                    }
                    if (label.isNotBlank() || actions.isNotEmpty() || role == "ProgressBar") {
                        val index = rows.size
                        val rect = Rect().also { node.getBoundsInScreen(it) }
                        rows.add(PhoneRow(label, role, actions, rect, rawId, path,
                            if (node.isCheckable) node.isChecked else null))
                        nodes.add(node)
                        if (focus && Node.ACTION_CLICK !in supported) focusOnly.add(index)
                        if (button != null && label.isNotEmpty() && !insideEditor) {
                            val row = rows[button]
                            if (row.label != label) rows[button] = row.copy(label = (row.label + " " + label).trim().take(140))
                        }
                        // A focusable but otherwise ordinary list container is not a button.
                        if (Node.ACTION_CLICK in supported || (focus && (editor ||
                            composerLabel(label, rawId) || node.childCount <= 2))) button = index
                    }
                    // If the wrapper carries a composer's accessibility name, pass precisely that
                    // meaning (not arbitrary wrapper prose) to an unnamed child exposing SET_TEXT.
                    composerContext = if (node.childCount <= 4 && composerLabel(label, rawId)) 2 else maxOf(0, composerContext - 1)
                    protectDescendants = insideEditor || editor
                }
                for (i in 0 until minOf(100, node.childCount)) {
                    if (blocked || visited >= 480) break
                    val child=node.getChild(i)
                    if (child!=null) visit(child, "$path/$i", depth + 1, button, protectDescendants, composerContext)
                    else if (allowEmpty) blocked=true
                }
            }
            visit(root, "", 0, null, false, 0)
            if (blocked || (rows.isEmpty() && !allowEmpty)) return null
            // Never use the visual path to recover an incomplete or private tree.
            if (allowEmpty && (visited >= 480 || rows.any { "type" in it.actions })) return null
            // Some toolkits expose the placeholder as a sibling of an unnamed text
            // field, then remove it on input. Require one matching, overlapping hint
            // inside the same wrapper. Never adopt a search or unrelated form field.
            val fields = rows.indices.filter { "type" in rows[it].actions }
            if (fields.size == 1) {
                val i = fields.single()
                val row = rows[i]
                if (row.label.isEmpty() && !otherFieldMetadata(row.viewId.orEmpty()) &&
                    rows.singleOrNull { r -> r.path.substringBeforeLast('/') == row.path.substringBeforeLast('/') &&
                        r.actions.isEmpty() && promptHint.matches(r.label) && Rect.intersects(r.bounds, row.bounds)
                    } != null) rows[i] = row.copy(label = "Message")
            }
            val safeRows = rows.mapIndexed { i, row ->
                val actions = when {
                    manual.containsMatchIn(row.label) -> emptyList()
                    row.label.isEmpty() || (i in focusOnly && !composerLabel(row.label, row.viewId)) -> row.actions - "tap"
                    else -> row.actions
                }
                row.copy(label = row.label.ifBlank { row.role }, actions = actions)
            }
            // Long transcripts must not crowd the composer out of the 64-row planning packet.
            // Retain editors and nearby end-of-screen actions, then the latest observed rows.
            val keep = if (safeRows.size <= 64) safeRows.indices.toList() else {
                val reversed = safeRows.indices.reversed()
                (reversed.filter { "type" in safeRows[it].actions } +
                    reversed.filter { safeRows[it].actions.isNotEmpty() }.take(24) +
                    safeRows.indices.take(6) + reversed).distinct().take(64).sorted()
            }
            return PhoneScreen(root.windowId, keep.map(safeRows::get)) to keep.getOrNull(target)?.let(nodes::get)
        }
    }
}

internal data class PhoneAction(val op: String, val id: Int, val text: String) {
    fun execute(node: Node): Boolean {
        if (!node.isVisibleToUser || !node.isEnabled || node.isPassword || node.isAccessibilitySensitive()) return false
        val supported = node.actionList.map { it.id }
        return when (op) {
            "tap" -> when {
                Node.ACTION_CLICK in supported -> node.performAction(Node.ACTION_CLICK)
                node.isFocusable && !node.isFocused && Node.ACTION_FOCUS in supported -> node.performAction(Node.ACTION_FOCUS)
                else -> false
            }
            "forward" -> Node.ACTION_SCROLL_FORWARD in supported && node.performAction(Node.ACTION_SCROLL_FORWARD)
            "backward" -> Node.ACTION_SCROLL_BACKWARD in supported && node.performAction(Node.ACTION_SCROLL_BACKWARD)
            "type", "compose" -> {
                if (Node.ACTION_SET_TEXT !in supported) return false
                // Some virtual editors only implement SET_TEXT while focused.
                // Focus is local to this node. Never fall back to typing into a
                // global/current field or pasting through the system clipboard.
                if (!node.isFocused && node.isFocusable && Node.ACTION_FOCUS in supported) {
                    val old = node.text?.toString()
                    val hint = Build.VERSION.SDK_INT >= 26 && node.isShowingHintText
                    if (node.performAction(Node.ACTION_FOCUS) && (!node.refresh() ||
                        !node.isEnabled || !node.isVisibleToUser || node.isPassword || node.isAccessibilitySensitive() ||
                        (old != node.text?.toString() && !(hint && node.text.isNullOrEmpty())))) return false
                }
                node.performAction(Node.ACTION_SET_TEXT, Bundle().apply {
                    putCharSequence(Node.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
                })
            }
            else -> false
        }
    }

    companion object {
        private val aiPackages = mapOf(
            "com.deepseek.chat" to """(?:deep\s?seek|дипсик(?:е|ом|а|у)?)""",
            "com.openai.chatgpt" to """(?:chat\s?gpt|чат\s?гпт)""",
            "com.anthropic.claude" to """(?:claude|клод(?:е|ом|а|у)?)"""
        )
        private val veto = Regex("""(?iu)(?:^|[^\p{L}])(?:не|нет|никак(?:их|ого)|not|never|don't|don’t|do not|cannot|without|пример|цитата|example|quote)(?=$|[^\p{L}])""")
        private val sensitiveContent = Regex(
            """(?iu)(?:https?|ftp|mailto|tel):|www\.|\b[\p{L}\d-]+\.(?:[\p{L}]{2,24})(?:/|\b)|[\w.%+-]+@[\w.-]+|(?:^|\s)@[\w.-]+|(?:\d[\s()+-]*){7}|(?:api.?key|access.?token|secret|токен|ключ доступа|bearer)\b"""
        )

        // This is the user's ORIGINAL request, not the label, model proposal, page content or a
        // follow-up generated by the planner. Native package identity is mandatory (never app label).
        fun canCompose(goal: String, packageName: String?): Boolean {
            val app = aiPackages[packageName] ?: return false
            val raw = goal.lineSequence().first().trim().lowercase(java.util.Locale.ROOT)
            val constraints = raw.replace(Regex("""(?iu)(?<![\p{L}])(?:но\s+)?не повторяй (?:вопросы|фразы)(?=$|[,.;!?])"""), "")
                .replace(Regex("""(?iu)\b(?:but )?(?:don't|do not) repeat (?:questions|phrases)(?=$|[,.;!?])"""), "")
            if (raw.isEmpty() || veto.containsMatchIn(constraints)) return false
            // Do not ignore a later user veto. The client appends a fixed, non-authorizing resume
            // marker; discard just that instruction before checking the rest for vetoes.
            val remaining = goal.substringAfter('\n', "").replace("не повторяй выполненные шаги", "", ignoreCase = true)
            if (veto.containsMatchIn(remaining)) return false
            val name = Regex("""(?iu)(?<![\p{L}\p{N}])$app(?![\p{L}\p{N}])""")
            if (!name.containsMatchIn(raw)) return false
            val command = raw.replace(Regex("""(?iu)[«"“]($app)[»"”]"""), "$1")
                .replace(Regex("""(?iu)^(?:igseek\s+action\s*[:—-]?\s*|/phone\s+)"""), "")
                .replace(Regex("""(?iu)^(?:(?:привет|пожалуйста|please|hi|на (?:мо[её]м )?телефоне|on my phone|can you|можешь)[\s!,.?:]+)+"""), "")
            // A quoted *topic* is ordinary input; a quoted imperative is never authority.
            // Keep a barrier, rather than concatenating an unquoted prefix and suffix.
            val g = command.replace(Regex("""«[^«»]*»|"[^"]*"|“[^“”]*”"""), " [topic] ")
            if (g.any { it in "«»\"“”" }) return false
            val prep = """(?:в\s+|с\s+|with\s+|in\s+)(?:(?:приложении|приложением|the app)\s+)?$app"""
            val actor = """(?:с\s+(?:ним|ней|$app)|там|сам[аи]?|самостоятельно|лично\s+ты|ты)"""
            val dialogue = """(?:(?:сам[аи]?|самостоятельно|лично\s+ты|там|please|пожалуйста|ты)\s+){0,3}(?:(?:заведи|начни|веди|проведи|поддержи|продолжи|завести|начать|вести|провести|зав[её]л[аи]?|начал[аи]?|пров[её]л[аи]?)\s+(?:$actor\s+){0,4}(?:(?:коротк(?:ий|ую)|небольш(?:ой|ую)|кратк(?:ий|ую)|нов(?:ый|ую)|непринужд[её]нн(?:ый|ую))\s+)?(?:диалог|разговор|беседу|чат|общение)|(?:поговори|пообщайся|поговорить|пообщаться)\s+с\s+(?:ним|ней|$app)|(?:start|have|continue|hold|carry on)\s+(?:(?:a|the|our)\s+)?(?:(?:short|brief|new|casual|simple|(?:[1-9]|two|three|four|five|six|seven|eight|nine|ten)[- ](?:turn|message))\s+)?(?:conversation|dialogue|chat))(?=$|[^\p{L}])"""
            val launch = """(?:открой(?:те)?|запусти(?:те)?|зайди\s+в|перейди\s+в|open|launch)\s+(?:(?:приложение|the|app)\s+)*$app(?:\s+(?:и(?:\s+(?:затем|потом))?|а\s+затем|затем|потом|and(?:\s+then)?|then)\s+|\s*[,.;]\s*(?:(?:и(?:\s+(?:затем|потом))?|а\s+затем|затем|потом|and(?:\s+then)?|then)\s+)?)"""
            return Regex("""(?iu)^(?:$launch|$prep\s*[:,]?\s+)$dialogue""").containsMatchIn(g) ||
                (Regex("""(?iu)^$dialogue""").containsMatchIn(g) && Regex("""(?iu)$prep(?![\p{L}\p{N}])""").containsMatchIn(g))
        }

        fun isComposer(row: PhoneRow) = "type" in row.actions && PhoneScreen.composerLabel(row.label, row.viewId)

        // A virtual WebView/Compose editor need not set isEditable. Only use its explicit,
        // revalidated SET_TEXT capability. Caller has already matched package/window/snapshot.
        // Return null for an opaque value (not evidence that a draft is empty). Readback is
        // local-only, bounded and exact: a hint is empty, whitespace/private drafts are not.
        fun composerValue(node: Node, row: PhoneRow): String? {
            if (!isComposer(row)) return null
            return fieldValue(node, row)
        }

        // Only for local comparison before/after a write. Never serialize this value.
        fun fieldValue(node: Node, row: PhoneRow): String? {
            if ("type" !in row.actions || !node.isEnabled || !node.isVisibleToUser || node.isPassword ||
                node.isAccessibilitySensitive() || node.viewIdResourceName != row.viewId ||
                node.actionList.none { it.id == Node.ACTION_SET_TEXT }) return null
            val hint = if (Build.VERSION.SDK_INT >= 26) PhoneScreen.clean(node.hintText) else ""
            val metadata = "${PhoneScreen.clean(node.contentDescription)} $hint"
            if (PhoneScreen.sensitive(node.inputType, metadata) ||
                (isComposer(row) && PhoneScreen.otherFieldMetadata(metadata))) return null
            if (Build.VERSION.SDK_INT >= 26 && node.isShowingHintText) return ""
            val value = node.text ?: return null
            return if (value.length > 200) null else value.toString()
        }

        fun parse(json: JSONObject, screen: PhoneScreen, goal: String, packageName: String? = null): PhoneAction? {
            val op = json.opt("op") as? String ?: return null
            val id = json.opt("id") as? Int ?: return null
            val row = screen.rows.getOrNull(id) ?: return null
            val field = op == "type" || op == "compose"
            if (op == "compose") {
                if (!canCompose(goal, packageName) || !isComposer(row)) return null
            } else if (op !in row.actions || op !in listOf("tap", "type", "forward", "backward")) return null
            val value = if (field) {
                val input = json.opt("text") as? String ?: return null
                if (input.isBlank() || input != PhoneScreen.clean(input) ||
                    PhoneScreen.sensitive(0, input)) return null
                if (op == "type" && !goal.contains(input)) return null
                if (op == "compose" && sensitiveContent.containsMatchIn(input)) return null
                input
            } else ""
            if (json.length() != if (field) 3 else 2) return null
            return PhoneAction(op, id, value)
        }
    }
}
