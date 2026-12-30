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

internal data class PhoneScreen(val window: Int, val rows: List<PhoneRow>) {
    fun json() = JSONArray().also { out -> rows.forEachIndexed { id, row -> out.put(row.json(id)) } }
    fun preview() = rows.mapIndexed { i, row -> "${i + 1}. ${row.describe()}" }.joinToString("\n")

    companion object {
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

        // Only called on a local review, on sharing, and immediately before a confirmed step.
        fun read(root: Node, pkg: String, target: Int = -1): Pair<PhoneScreen, Node?>? {
            if (root.packageName?.toString() != pkg) return null
            val rows = mutableListOf<PhoneRow>()
            var visited = 0
            var selected: Node? = null
            var blocked = false
            fun visit(node: Node, path: String, depth: Int, parentButton: Int?) {
                if (blocked || depth > 24 || ++visited > 220 || rows.size >= 64 ||
                    node.packageName?.toString() != pkg || node.windowId != root.windowId) return
                var button = parentButton
                if (node.isVisibleToUser) {
                    if (node.isPassword || node.isAccessibilitySensitive()) {
                        blocked = true
                        return
                    }
                    val hint = if (Build.VERSION.SDK_INT >= 26) node.hintText else null
                    // Never include field contents, even if a login field was marked as ordinary text.
                    val label = listOfNotNull(node.contentDescription, if (node.isEditable) hint else node.text)
                        .map(::clean).filter { it.isNotBlank() }.distinct().joinToString(" · ").take(140)
                    if (sensitive(node.inputType, label + " " + node.viewIdResourceName.orEmpty())) {
                        blocked = true
                        return
                    }
                    val role = clean(node.className).substringAfterLast('.').take(40).ifEmpty { "View" }
                    val actions = mutableListOf<String>()
                    val supported = node.actionList.map { it.id }
                    if (node.isEnabled) {
                        if (node.isClickable && Node.ACTION_CLICK in supported) actions.add("tap")
                        if (node.isEditable && Node.ACTION_SET_TEXT in supported) actions.add("type")
                        if (Node.ACTION_SCROLL_FORWARD in supported) actions.add("forward")
                        if (Node.ACTION_SCROLL_BACKWARD in supported) actions.add("backward")
                    }
                    if (label.isNotBlank() || actions.isNotEmpty()) {
                        val index = rows.size
                        if (index == target) selected = node
                        val rect = Rect().also { node.getBoundsInScreen(it) }
                        rows.add(PhoneRow(label, role, actions, rect, node.viewIdResourceName, path,
                            if (node.isCheckable) node.isChecked else null))
                        // Many list items put their text in children of the clickable parent.
                        if (button != null && label.isNotEmpty()) {
                            val row = rows[button]
                            if (row.label != label) rows[button] = row.copy(label = (row.label + " " + label).trim().take(140))
                        }
                        if ("tap" in actions) button = index
                    }
                }
                for (i in 0 until minOf(80, node.childCount)) {
                    if (blocked || visited >= 220 || rows.size >= 64) break
                    node.getChild(i)?.let { visit(it, "$path/$i", depth + 1, button) }
                }
            }
            visit(root, "", 0, null)
            if (blocked || rows.isEmpty()) return null
            val safeRows = rows.map { row ->
                val actions = when {
                    manual.containsMatchIn(row.label) -> emptyList()
                    row.label.isEmpty() -> row.actions - "tap"
                    else -> row.actions
                }
                row.copy(label = row.label.ifBlank { row.role }, actions = actions)
            }
            return PhoneScreen(root.windowId, safeRows) to selected
        }
    }
}

internal data class PhoneAction(val op: String, val id: Int, val text: String) {
    fun execute(node: Node): Boolean = when (op) {
        "tap" -> node.performAction(Node.ACTION_CLICK)
        "forward" -> node.performAction(Node.ACTION_SCROLL_FORWARD)
        "backward" -> node.performAction(Node.ACTION_SCROLL_BACKWARD)
        "type" -> node.performAction(Node.ACTION_SET_TEXT, Bundle().apply {
            putCharSequence(Node.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        })
        else -> false
    }

    companion object {
        fun parse(json: JSONObject, screen: PhoneScreen, goal: String): PhoneAction? {
            val op = json.opt("op") as? String ?: return null
            val id = json.opt("id") as? Int ?: return null
            val row = screen.rows.getOrNull(id) ?: return null
            if (op !in row.actions || op !in listOf("tap", "type", "forward", "backward")) return null
            val value = if (op == "type") {
                val input = json.opt("text") as? String ?: return null
                if (input.isBlank() || input != PhoneScreen.clean(input) || !goal.contains(input) ||
                    PhoneScreen.sensitive(0, input)) return null
                input
            } else ""
            if (json.length() != if (op == "type") 3 else 2) return null
            return PhoneAction(op, id, value)
        }
    }
}
