package com.igseek.app

import android.app.AlertDialog
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import android.content.Intent
import android.os.Build
import android.os.SystemClock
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
    private var targetPackage = ""
    private var progress = PhoneRunProgress()
    private var previous: PhoneScreen? = null
    private var stalled = 0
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
        targetPackage = ""
        progress = PhoneRunProgress()
        previous = null
        stalled = 0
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
                targetPackage = component.packageName
                access.begin(this, component.packageName)
                service = access
            }
            activity.startActivity(Intent.makeMainActivity(component).addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED))
            if (access == null) close("opened", label)
            else scheduleScreen()
        }.onFailure { close("error") }
    }

    /** Never write/read the value into a frame; compare just this safe, revalidated app editor. */
    private fun valueAt(access: PhoneAppService, screen: PhoneScreen, id: Int): String? {
        val (fresh, node) = access.screen(this, id) ?: return null
        val row = screen.rows.getOrNull(id) ?: return null
        if (fresh.window != screen.window || fresh.rows.getOrNull(id) != row || node == null ||
            !PhoneAction.isComposer(row) || !node.refresh() || node.windowId != fresh.window ||
            node.packageName?.toString() != targetPackage || !node.isEnabled || !node.isVisibleToUser ||
            node.isPassword || node.isAccessibilitySensitive()) return null
        return PhoneAction.composerValue(node, row)
    }

    private fun dialogue() = PhoneAction.canCompose(goal, targetPackage) && PhoneRunProgress.target(goal) in 1..100
    private fun editor(screen: PhoneScreen) = screen.rows.indices.singleOrNull { PhoneAction.isComposer(screen.rows[it]) }
    private fun sendControl(screen: PhoneScreen): Int? {
        // Sharing sheets, feedback/support/recipient forms and group chats are NOT an AI thread.
        if (screen.rows.any { outsideChat.containsMatchIn(it.label) }) return null
        return screen.rows.indices.singleOrNull { i ->
            val row = screen.rows[i]
            "tap" in row.actions && sendLabel.matches(row.label) && !row.role.contains("Switch", true) &&
                !row.role.contains("CheckBox", true)
        }
    }

    private fun scheduleScreen(attempt: Int = 0, waiting: Boolean = false) {
        val current = session
        val access = service ?: return
        if (attempt == 0) access.showProgress(this)
        handler.postDelayed({
            if (session != current || reply == null || pending != null) return@postDelayed
            val screen = access.screen(this)?.first
            if (screen == null) {
                if (attempt < 12) scheduleScreen(attempt + 1, waiting) else close("protected")
                return@postDelayed
            }
            progress.observe(screen, SystemClock.elapsedRealtime())
            val before = previous
            // Wait locally on redraw/streaming: no model calls during this window. A late screen
            // is not a failed step, and an unchanged screen is never proof a side effect happened.
            val same = before != null && screen == before
            val needReply = progress.awaiting == "echo" || progress.awaiting == "reply"
            if ((needReply && attempt < 8) || (waiting && same && attempt < 4) ||
                (!waiting && same && attempt < 2)) {
                scheduleScreen(attempt + 1, waiting)
                return@postDelayed
            }
            if (same && lastAction.isNotEmpty()) {
                lastAction = lastAction.take(290) + " Видимые элементы пока не изменились."
            }
            previous = screen
            pending = screen
            frame = UUID.randomUUID().toString()
            val canCompose = dialogue()
            val field = if (canCompose) editor(screen) else null
            val value = field?.let { valueAt(access, screen, it) }
            val composeId = field?.takeIf { value == "" && progress.awaiting == "idle" &&
                !screen.rows.any { r -> outsideChat.containsMatchIn(r.label) } }
            val sendId = field?.takeIf { progress.owns(screen, it, value) }?.let { sendControl(screen) }
            val packet = JSONObject().put("frame", frame).put("app", label).put("rows", screen.json())
                .put("steps", steps).put("last", lastAction).put("progress", progress.json(canCompose, composeId, sendId))
            reply?.invoke("partial", packet.toString())
        }, if (attempt == 0) 230L else 300L)
    }

    private fun propose(json: JSONObject, screen: PhoneScreen): Boolean {
        val access = service ?: return false
        val quotaNote = if (quotaLabel.isEmpty()) "" else "\n\n$quotaLabel"
        val op = json.optString("op")
        if (op == "answer" || op == "incomplete") {
            val answer = json.opt("text") as? String ?: return false
            if (answer.isBlank() || answer.length > 2000 || json.length() != 2) return false
            // Leave the user in the requested app. The completed reply is available
            // on return to IGseek, without a compulsory final confirmation.
            if (op == "answer" && dialogue() &&
                (progress.awaiting != "idle" || progress.replies < PhoneRunProgress.target(goal))) {
                close("incomplete", "Не весь диалог подтверждён: отправлено сообщений: ${progress.sent}, получено ответов: ${progress.replies}.")
            } else close(op, answer)
            return true
        }
        if (op == "wait") {
            if (json.length() != 1) return false
            if (progress.waits >= (if (progress.awaiting in setOf("echo", "reply")) 14 else 4)) {
                close("incomplete", "Экран не подтвердил следующий шаг вовремя. Повторно ничего не отправлено.")
                return true
            }
            progress.waited()
            lastAction = "Ожидаю подтверждения на экране."
            scheduleScreen(waiting = true)
            return true
        }
        val step = PhoneAction.parse(json, screen, goal, targetPackage) ?: return false
        val row = screen.rows[step.id]
        val detail = when (step.op) {
            "tap" -> "Нажать"
            "forward" -> "Прокрутить вперёд"
            "backward" -> "Прокрутить назад"
            else -> "Заменить текст на «" + step.text + "» в поле"
        } + " «" + row.describe() + "» (№ " + (step.id + 1) + ")"
        val current = session
        val inDialogue = dialogue()
        if (step.op == "compose" && !inDialogue) return false
        val composer = if (inDialogue) editor(screen) else null
        val trustedSend = inDialogue && step.op == "tap" && progress.awaiting == "draft" &&
            composer != null && sendControl(screen) == step.id && progress.owns(screen, composer,
                valueAt(access, screen, composer))
        // From generating a draft through receiving a reply, only read/wait or dispatch the
        // exact reviewed draft ONCE. A planner must not edit a user draft, press an unrelated
        // button with the draft left in place, or retry a send while delivery is uncertain.
        if (progress.awaiting != "idle" && !trustedSend) {
            lastAction = "Следующий шаг не подтверждён. Новое действие не выполнено."
            progress.record(step.op, step.id, "failed")
            if (++stalled >= 3) close("incomplete", lastAction) else scheduleScreen(waiting = true)
            return true
        }
        if (inDialogue && step.op == "compose" && (composer != step.id ||
            progress.replies >= PhoneRunProgress.target(goal) || valueAt(access, screen, step.id) != "" ||
            screen.rows.any { outsideChat.containsMatchIn(it.label) })) {
            close("incomplete", "Не удалось подтвердить пустое поле диалога. Существующий текст не изменён.")
            return true
        }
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
                progress.record(step.op, step.id, "stale")
                if (++stalled >= 5) close("incomplete", lastAction) else scheduleScreen()
                return
            }
            if (trustedSend && (composer == null || !progress.owns(fresh.first, composer,
                    valueAt(access, fresh.first, composer)) || sendControl(fresh.first) != step.id)) {
                close("incomplete", "Поле или адресат изменились. Сообщение не отправлено.")
                return
            }
            if (step.op == "compose" && (valueAt(access, fresh.first, step.id) != "" ||
                    fresh.first.rows.any { outsideChat.containsMatchIn(it.label) })) {
                close("incomplete", "Поле уже не пустое или экран изменился. Текст не заменён.")
                return
            }
            val signature = step.op + "|" + row.path + "|" + screen.hashCode()
            repeats = if (signature == lastAttempt) repeats + 1 else 0
            lastAttempt = signature
            if (repeats >= 2) {
                close("incomplete", "Не удалось продвинуться: приложение не изменило экран после повторных действий.")
                return
            }
            if (step.execute(node)) {
                progress.changed()
                steps++
                if (step.op == "compose") {
                    progress.record("compose", step.id, "accepted")
                    // ACTION_SET_TEXT can acknowledge before the editor actually renders it.
                    // Retry readback locally, not the write. Never expose a send before it matches.
                    fun readback(n: Int) {
                        if (session != current || reply == null) return
                        val now = access.screen(this)?.first
                        val field = now?.let { editor(it) }
                        if (now != null && now.window == screen.window && field != null &&
                            now.rows[field].path == row.path && valueAt(access, now, field) == step.text) {
                            progress.composed(now, row.path, step.text)
                            lastAction = "Текст введён и проверен, но ещё не отправлен."
                            stalled = 0
                            scheduleScreen()
                        } else if (n < 5) handler.postDelayed({ readback(n + 1) }, 180L)
                        else close("incomplete", "Не удалось проверить введённый текст. Сообщение не отправлено.")
                    }
                    readback(0)
                    return
                }
                progress.record(step.op, step.id, "accepted")
                if (trustedSend) {
                    progress.dispatched(fresh.first)
                    lastAction = "Нажата кнопка отправки. Ожидаю сообщение в переписке."
                } else lastAction = if (step.op == "type") "Ввод текста принят приложением." else detail.take(300)
                stalled = 0
            } else {
                progress.record(step.op, step.id, "failed")
                lastAction = "Приложение отклонило действие."
                if (++stalled >= 4) { close("incomplete", lastAction); return }
            }
            scheduleScreen()
        }

        // Navigation, scrolling and text explicitly supplied by the user are
        // routine steps. Preserve confirmation before external or irreversible actions.
        if (requiresConfirmation(step, row) && !trustedSend) {
            access.show(this, "IGseek Action · Подтвердите действие в $label", detail + quotaNote,
                "Выполнить") { execute() }
        } else {
            access.showProgress(this, executing = true)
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
        private val sendLabel = Regex("""(?:send|send message|send prompt|отправить|отправить сообщение|отправить запрос)""", RegexOption.IGNORE_CASE)
        private val outsideChat = Regex("""(?:^|\s)(?:recipient|addressee|send to|share with|feedback|support chat|group chat|group members|получатель|кому отправить|поделиться с|обратная связь|чат поддержки|участники группы)(?:$|[\s:])""", RegexOption.IGNORE_CASE)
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
                key.contains("deepseek") -> listOf("дипсик", "дипсике", "дип сик", "дипсика", "дипсику")
                key.contains("chatgpt") -> listOf("чатгпт", "чат гпт", "чатджипити")
                key.contains("claude") -> listOf("клод", "клода", "клоде", "клоду")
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
