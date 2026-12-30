package com.igseek.app

import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.WindowManager
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.util.UUID

/** One user-initiated Assistant request, one chosen launchable app, no durable permissions per site. */
internal class PhoneAppSession(private val activity: AppCompatActivity) {
    private val handler = Handler(Looper.getMainLooper())
    private var dialog: AlertDialog? = null
    private var service: PhoneAppService? = null
    private var reply: ((String, String) -> Unit)? = null
    private var session = ""
    private var goal = ""
    private var label = ""
    private var pending: PhoneScreen? = null
    private var frame = ""
    private var steps = 0
    private var lastAction = ""
    private var quotaLabel = ""
    private var lastAttempt = ""
    private var repeats = 0
    private val onLock = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) close()
        }
    }
    private val expire = Runnable { close("timeout") }

    fun close(status: String = "cancelled", text: String = "") {
        val notify = reply
        reply = null
        if (notify != null) runCatching { activity.unregisterReceiver(onLock) }
        dialog?.dismiss()
        dialog = null
        handler.removeCallbacksAndMessages(null)
        service?.end(this)
        service = null
        pending = null
        frame = ""
        goal = ""
        session = ""
        label = ""
        steps = 0
        lastAction = ""
        quotaLabel = ""
        lastAttempt = ""
        repeats = 0
        runCatching { notify?.invoke(status, text) }
    }

    fun returnedToApp() {
        if (service != null) close()
    }

    fun receive(data: JSONObject, respond: (String, String) -> Unit) {
        val key = data.optString("session")
        if (key.length !in 16..80) return respond("invalid", "")
        when (data.optString("action")) {
            "phoneStart" -> {
                if (reply != null || (activity as? MainActivity)?.canStartPhoneTask() != true)
                    return respond("busy", "")
                val request = data.optString("goal").trim()
                if (request.length !in 1..1600) return respond("invalid", "")
                goal = request
                session = key
                reply = respond
                handler.postDelayed(expire, 600_000)
                runCatching {
                    ContextCompat.registerReceiver(activity, onLock, IntentFilter(Intent.ACTION_SCREEN_OFF),
                        ContextCompat.RECEIVER_NOT_EXPORTED)
                    choose()
                }.onFailure { close("error") }
            }
            "phoneStop" -> {
                if (session == key) {
                    // Only display local, fixed copy. Cancel pending execution first. Old web
                    // clients emit no notice and still close immediately.
                    val notice = when (data.optString("notice")) {
                        "daily" -> "Время на сегодня закончилось. Лимит обновится в 00:00 UTC."
                        "unavailable" -> "Анализ экрана недоступен. Подробнее в IGseek."
                        else -> null
                    }
                    val access = service
                    if (notice != null && pending != null && access != null) {
                        pending = null
                        frame = ""
                        access.show(this, "IGseek Action", notice, "В IGseek") { finish("cancelled", "") }
                    } else close()
                }
                respond("ok", "")
            }
            "phoneStep" -> {
                val snapshot = pending
                if (session != key || frame.isBlank() || frame != data.optString("frame") || snapshot == null)
                    return respond("stale", "")
                pending = null
                frame = ""
                // Read-only, settled snapshot for display. Native never grants an AI step
                // from this value; the server authorizes and meters every model call.
                val quota = data.optJSONObject("quota")
                quotaLabel = when (quota?.optString("tier")) {
                    "ultra" -> "Ultra · без суточного лимита"
                    "free", "pro" -> quota?.optInt("remainingSeconds", -1)?.takeIf { it in 0..86400 }?.let {
                        "Осталось на сегодня: ${it / 60} мин ${it % 60} с"
                    }.orEmpty()
                    else -> ""
                }
                val valid = runCatching { propose(data.getJSONObject("proposal"), snapshot) }.getOrDefault(false)
                if (!valid) close("invalid")
                respond(if (valid) "ok" else "invalid", "")
            }
        }
    }

    private fun show(builder: AlertDialog.Builder) {
        val current = session
        val alert = builder.setOnCancelListener { if (session == current) close() }.create()
        dialog = alert
        alert.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        alert.show()
        alert.listView?.filterTouchesWhenObscured = true
        for (which in -3..-1) alert.getButton(which)?.filterTouchesWhenObscured = true
    }

    private fun installedApps(): List<Pair<String, ComponentName>> {
        val pm = activity.packageManager
        return pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).filter {
            it.activityInfo.exported && it.activityInfo.enabled &&
                it.activityInfo.packageName !in setOf(activity.packageName, "com.igseek.app", "com.igseek.app.stable")
        }.map {
            val name = PhoneScreen.clean(it.loadLabel(pm)).take(60).ifBlank { it.activityInfo.packageName.take(60) }
            name to ComponentName(it.activityInfo.packageName, it.activityInfo.name)
        }.distinctBy { it.second.packageName }.sortedBy { it.first.lowercase() }
    }

    /** Local read-only intent resolution: only a yes/no leaves the launcher inventory. */
    fun resolve(request: String): Boolean {
        if (request.length !in 1..1600 || (activity as? MainActivity)?.canStartPhoneTask() != true) return false
        return bestMatches(request, installedApps()).isNotEmpty()
    }

    private fun choose() {
        val apps = installedApps()
        if (apps.isEmpty()) return close("unavailable")
        val matches = bestMatches(goal, apps)
        if (matches.size == 1) {
            val (name, component) = matches.single()
            label = name
            startChosen(component)
            return
        }
        // Only when the app cannot be resolved uniquely is a user choice necessary.
        val choices = if (matches.isNotEmpty()) matches else apps
        val current = session
        show(AlertDialog.Builder(activity)
            .setTitle("IGseek Action · Уточните приложение")
            .setItems(choices.map { it.first }.toTypedArray()) { _, index ->
                if (session != current) return@setItems
                val (name, component) = choices[index]
                label = name
                startChosen(component)
            }.setNegativeButton("Отмена") { _, _ -> close() })
    }

    private fun startChosen(component: ComponentName) {
        if (openOnly(goal, label, component.packageName)) return launch(component, null)
        if (!canInspect(component.packageName)) return close("protected")
        val access = PhoneAppService.connected
        if (access != null) launch(component, access) else explain()
    }

    private fun explain() {
        show(AlertDialog.Builder(activity).setTitle("IGseek Action · Доступ к экрану")
            .setMessage("В разделе «Специальные возможности» включите «IGseek Action», затем вернитесь и повторите запрос. Служба может читать содержимое окон и нажимать кнопки. IGseek Action использует её в выбранном приложении. После вашего запроса IGseek анализирует доступные элементы выбранного приложения и выполняет обычные шаги автоматически. Вы можете остановить работу в любой момент. Защищённые и значимые действия требуют подтверждения. Не передавайте секретные данные. Отключить службу можно там же.")
            .setNegativeButton("Отмена") { _, _ -> close() }
            .setPositiveButton("В настройки") { _, _ ->
                runCatching { activity.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
                    .onSuccess { close("setup") }.onFailure { close("error") }
            })
    }

    private fun launch(component: ComponentName, access: PhoneAppService?) {
        dialog = null
        runCatching {
            if (access != null) {
                access.begin(this, component.packageName)
                service = access
            }
            activity.startActivity(Intent.makeMainActivity(component).addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))
            if (access == null) close("opened", label)
            else scheduleScreen()
        }.onFailure { close("error") }
    }

    private fun scheduleScreen(attempt: Int = 0) {
        val current = session
        val access = service ?: return
        if (attempt == 0) access.show(this, "IGseek Action · $label",
            "Анализирую экран…" + if (quotaLabel.isEmpty()) "" else "\n$quotaLabel")
        handler.postDelayed({
            if (session != current || reply == null || pending != null) return@postDelayed
            val screen = access.screen(this)?.first
            if (screen == null) {
                if (attempt < 12) scheduleScreen(attempt + 1)
                else close("protected")
            } else {
                pending = screen
                frame = UUID.randomUUID().toString()
                val packet = JSONObject().put("frame", frame).put("app", label).put("rows", screen.json())
                    .put("steps", steps).put("last", lastAction)
                access.show(this, "IGseek Action · $label", "Анализирую экран…")
                reply?.invoke("partial", packet.toString())
            }
        }, if (attempt == 0) 550 else 350)
    }

    private fun propose(json: JSONObject, screen: PhoneScreen): Boolean {
        val access = service ?: return false
        val quotaNote = if (quotaLabel.isEmpty()) "" else "\n\n$quotaLabel"
        if (json.optString("op") == "answer") {
            val answer = json.opt("text") as? String ?: return false
            if (answer.isBlank() || answer.length > 2000 || json.length() != 2) return false
            // Leave the user in the requested app. The completed reply is available
            // on return to IGseek, without a compulsory final confirmation.
            close("answer", answer)
            return true
        }
        val step = PhoneAction.parse(json, screen, goal) ?: return false
        val row = screen.rows[step.id]
        val detail = when (step.op) {
            "tap" -> "Нажать"
            "forward" -> "Прокрутить вперёд"
            "backward" -> "Прокрутить назад"
            else -> "Заменить текст на «" + step.text + "» в поле"
        } + " «" + row.describe() + "» (№ " + (step.id + 1) + ")"
        val current = session
        fun execute() {
            if (session != current || reply == null) return
            val fresh = access.screen(this, step.id)
            val node = fresh?.second
            // Check the actual target and window again; unrelated dynamic list
            // changes must not invalidate an otherwise identical target.
            if (fresh == null || fresh.first.window != screen.window || fresh.first.rows.getOrNull(step.id) != row ||
                node == null || !node.refresh() || node.windowId != screen.window ||
                !node.isEnabled || !node.isVisibleToUser || node.isPassword ||
                node.viewIdResourceName != row.viewId || node.isAccessibilitySensitive() ||
                android.graphics.Rect().also { node.getBoundsInScreen(it) } != row.bounds) {
                lastAction = "Экран изменился, шаг не выполнен."
                scheduleScreen()
                return
            }
            val signature = step.op + "|" + row.path + "|" + row.label + "|" + screen.window
            repeats = if (signature == lastAttempt) repeats + 1 else 0
            lastAttempt = signature
            if (repeats >= 2) {
                close("answer", "Не удалось продвинуться: приложение не изменило экран после повторных действий.")
                return
            }
            if (step.execute(node)) {
                steps++
                lastAction = detail.take(360)
            } else lastAction = "Приложение отклонило действие: " + detail.take(300)
            scheduleScreen()
        }

        // Navigation, scrolling and text explicitly supplied by the user are
        // routine steps. Preserve confirmation before external or irreversible actions.
        if (requiresConfirmation(step, row)) {
            access.show(this, "IGseek Action · Подтвердите действие в $label", detail + quotaNote,
                "Выполнить") { execute() }
        } else {
            access.show(this, "IGseek Action · $label", detail + quotaNote)
            handler.post { execute() }
        }
        return true
    }

    private fun finish(status: String, text: String) {
        close(status, text)
        activity.startActivity(Intent(activity, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    }

    companion object {
        // A tool prefix is not an app name ("Phone" / "Телефон"). Avoid substring matches.
        internal fun appQuery(goal: String) = goal.replace(
            Regex("""(?i)(?:^|\s)(?:igseek\s+action|/phone|на (?:мо[её]м )?телефоне|on (?:my |the )?phone)(?=$|[\s:—,.!?-])"""), " "
        )
        internal fun matchesLabel(query: String, label: String): Boolean = matchAt(query, label) >= 0

        private fun matchAt(query: String, label: String): Int {
            if (label.length < 2) return -1
            var start = query.indexOf(label, ignoreCase = true)
            while (start >= 0) {
                if (query.getOrNull(start - 1)?.isLetterOrDigit() != true &&
                    query.getOrNull(start + label.length)?.isLetterOrDigit() != true) return start
                start = query.indexOf(label, start + 1, ignoreCase = true)
            }
            return -1
        }

        private fun aliases(label: String, pkg: String): List<String> {
            val key = label.lowercase()
            val more = when {
                pkg.startsWith("org.telegram.") || key == "telegram" -> listOf("телеграм", "телеграмм", "телеграме", "телеграмме", "телеграммчик", "телегу", "тг", "tg")
                pkg.startsWith("com.whatsapp") || key.contains("whatsapp") -> listOf("ватсап", "вотсап", "вацап", "whats app")
                key.contains("youtube") -> listOf("ютуб", "ютубе")
                key.contains("instagram") -> listOf("инстаграм", "инстаграме", "инста")
                key.contains("tiktok") -> listOf("тикток", "тиктоке", "tik tok")
                key.contains("discord") -> listOf("дискорд", "дискорде")
                key.contains("chrome") -> listOf("хром", "хроме")
                key.contains("spotify") -> listOf("спотифай")
                key.contains("deepseek") -> listOf("дипсик", "дипсике")
                key.contains("chatgpt") -> listOf("чатгпт", "чат гпт")
                else -> emptyList()
            }
            return (listOf(label) + more).distinct()
        }

        internal fun bestMatches(goal: String, apps: List<Pair<String, ComponentName>>): List<Pair<String, ComponentName>> {
            val query = appQuery(goal)
            val matches = apps.mapNotNull { item ->
                val match = aliases(item.first, item.second.packageName)
                    .mapNotNull { alias -> matchAt(query, alias).takeIf { it >= 0 }?.let { it to alias.length } }
                    .minWithOrNull(compareBy<Pair<Int,Int>> { it.first }.thenByDescending { it.second })
                match?.let { item to it }
            }
            val best = matches.minWithOrNull(compareBy<Pair<Pair<String,ComponentName>,Pair<Int,Int>>> { it.second.first }
                .thenByDescending { it.second.second })?.second ?: return emptyList()
            return matches.filter { it.second == best }.map { it.first }
        }

        internal fun openOnly(goal: String, label: String, pkg: String): Boolean {
            val text = appQuery(goal).trim().trim(':', '—', '-', ' ', '.', '!', '?', '«', '»')
            val tail = text.replace(Regex("""(?i)^(?:(?:пожалуйста|(?:ты\s+)?можешь(?:\s+ли)?(?:\s+ты)?|please|can you)[, ]+)*(?:открой(?:те)?|открыть|запусти(?:те)?|запустить|зайди|зайти|перейди|перейти|open|launch|go to)\s+(?:(?:мне|там|в|приложение|app|the|my)\s+)*"""), "")
                .trim().trim('«', '»', '"', '\'', '.', '!', '?', ' ')
            return text != tail && aliases(label, pkg).any { tail.equals(it, ignoreCase = true) }
        }

        internal fun requiresConfirmation(step: PhoneAction, row: PhoneRow): Boolean {
            if (step.op != "tap") return false
            val label = row.label
            if (row.role.contains("Switch", true) || row.role.contains("CheckBox", true)) return true
            return Regex("""(?i)^(?:отправить|отправка|опубликовать|поделиться|переслать|позвонить|удалить|купить|оплатить|сохранить|подтвердить|разрешить|установить|подписаться|репост|send|post|publish|share|forward|call|delete|buy|pay|save|confirm|allow|install|subscribe|repost)(?=$|[\s:,.])""").containsMatchIn(label)
                || Regex("""(?i)(?:^|[_./])(?:send|submit|publish|buy|pay|delete|confirm|share|call)(?:$|[_./])""")
                    .containsMatchIn(row.viewId.orEmpty())
        }

        internal fun canInspect(pkg: String) = pkg !in setOf("android", "com.igseek.app", "com.igseek.app.stable",
            "com.android.settings", "com.android.systemui", "com.google.android.gms",
            "com.android.vending", "com.android.phone") &&
            !Regex("permissioncontroller|packageinstaller|authenticator|password|keychain|bank|wallet|autofill|\\.settings($|\\.)",
                RegexOption.IGNORE_CASE).containsMatchIn(pkg)
    }
}
