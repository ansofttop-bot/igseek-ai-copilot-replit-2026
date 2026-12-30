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
                handler.postDelayed(expire, 240_000)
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

    private fun choose() {
        val pm = activity.packageManager
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val queryText = appQuery(goal)
        val apps = pm.queryIntentActivities(query, 0).filter {
            it.activityInfo.exported && it.activityInfo.enabled && it.activityInfo.packageName !in setOf(activity.packageName, "com.igseek.app", "com.igseek.app.stable")
        }.map {
            val name = PhoneScreen.clean(it.loadLabel(pm)).take(60).ifBlank { it.activityInfo.packageName.take(60) }
            name to ComponentName(it.activityInfo.packageName, it.activityInfo.name)
        }.distinctBy { it.second }.sortedBy { it.first.lowercase() }
        if (apps.isEmpty()) return close("unavailable")
        // A unique label goes directly to native confirmation. Keep the launcher inventory local.
        val matches = apps.filter { matchesLabel(queryText, it.first) }
        if (matches.size == 1) {
            label = matches.single().first
            confirm(matches.single().second)
            return
        }
        val choices = matches + (apps - matches.toSet())
        val current = session
        show(AlertDialog.Builder(activity)
            .setTitle("IGseek Action · Выберите приложение")
            .setItems(choices.map { it.first }.toTypedArray()) { _, index ->
                if (session != current) return@setItems
                val (name, component) = choices[index]
                label = name
                confirm(component)
            }.setNegativeButton("Отмена") { _, _ -> close() })
    }

    private fun confirm(component: ComponentName) {
        val current = session
        val builder = AlertDialog.Builder(activity)
            .setTitle("IGseek Action · $label")
            .setMessage(component.packageName + "\n\n" + goal +
                "\n\n«Открыть» только запускает приложение. «С ассистентом» позволяет проверить и передать модели текст и кнопки экрана. Каждое действие требует подтверждения. В лимит входит только анализ модели, не ожидание ответа от вас.")
            .setNegativeButton("Отмена") { _, _ -> close() }
            .setPositiveButton("Открыть") { _, _ ->
                if (current == session) launch(component, null)
            }
        if (canInspect(component.packageName)) builder.setNeutralButton("С ассистентом") { _, _ ->
            if (current != session) return@setNeutralButton
            val access = PhoneAppService.connected
            if (access != null) launch(component, access) else explain()
        }
        show(builder)
    }

    private fun explain() {
        show(AlertDialog.Builder(activity).setTitle("IGseek Action · Доступ к экрану")
            .setMessage("В разделе «Специальные возможности» включите «IGseek Action», затем вернитесь и повторите запрос. Служба может читать содержимое окон и нажимать кнопки. IGseek Action использует её в выбранном приложении. Вы проверяете данные перед каждой отправкой модели и подтверждаете каждое действие. Не передавайте секретные данные. Отключить службу можно там же.")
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
            else ready("Проверьте, что открыт нужный экран. Пока ничего не отправлено.")
        }.onFailure { close("error") }
    }

    private fun ready(message: String) {
        if (steps >= 6) {
            service?.show(this, "IGseek Action · $label", "$message\nДостигнут лимит шагов.", "В IGseek") {
                finish("completed", steps.toString())
            }
            return
        }
        service?.show(this, "IGseek Action · $label", message, "Проверить экран") {
            val screen = service?.screen(this)?.first
            if (screen == null) ready("Экран защищён, недоступен или открыто другое приложение.")
            else review(screen)
        }
    }

    private fun review(screen: PhoneScreen) {
        service?.show(this, "IGseek Action · $label",
            "Проверьте личные данные. IGseek отправит модели запрос и эти элементы.\n\n" +
                goal + "\n" + (if (lastAction.isEmpty()) "" else "Последний шаг · $lastAction\n") +
                "\n" + screen.preview(), "Отправить модели") {
            if (service?.screen(this)?.first != screen) ready("Экран изменился. Проверьте его заново.")
            else {
                pending = screen
                frame = UUID.randomUUID().toString()
                val packet = JSONObject().put("frame", frame).put("app", label).put("rows", screen.json())
                    .put("steps", steps).put("last", lastAction)
                service?.show(this, "IGseek Action · $label", "Анализирую экран…")
                reply?.invoke("partial", packet.toString())
            }
        }
    }

    private fun propose(json: JSONObject, screen: PhoneScreen): Boolean {
        val access = service ?: return false
        val quotaNote = if (quotaLabel.isEmpty()) "" else "\n\n$quotaLabel"
        if (json.optString("op") == "answer") {
            val answer = json.opt("text") as? String ?: return false
            if (answer.isBlank() || answer.length > 2000 || json.length() != 2) return false
            access.show(this, "Ответ IGseek Action · $label", answer + quotaNote, "В IGseek") { finish("answer", answer) }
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
        access.show(this, "IGseek Action · Подтвердите шаг в $label", detail + quotaNote, "Выполнить") {
            val fresh = access.screen(this, step.id)
            val node = fresh?.second
            if (fresh?.first != screen || node == null || !node.refresh() ||
                node.windowId != screen.window || !node.isEnabled || !node.isVisibleToUser || node.isPassword ||
                node.viewIdResourceName != row.viewId || node.isAccessibilitySensitive() ||
                android.graphics.Rect().also { node.getBoundsInScreen(it) } != row.bounds) {
                ready("Экран изменился. Действие отменено.")
            } else if (step.execute(node)) {
                steps++
                lastAction = detail.take(360)
                ready("Android принял действие. Проверьте результат перед следующим шагом.")
            } else ready("Приложение отклонило действие.")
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
        internal fun matchesLabel(query: String, label: String): Boolean {
            if (label.length < 2) return false
            val start = query.indexOf(label, ignoreCase = true)
            if (start < 0) return false
            return query.getOrNull(start - 1)?.isLetterOrDigit() != true &&
                query.getOrNull(start + label.length)?.isLetterOrDigit() != true
        }

        internal fun canInspect(pkg: String) = pkg !in setOf("android", "com.igseek.app", "com.igseek.app.stable",
            "com.android.settings", "com.android.systemui", "com.google.android.gms",
            "com.android.vending", "com.android.phone") &&
            !Regex("permissioncontroller|packageinstaller|authenticator|password|keychain|bank|wallet|autofill|\\.settings($|\\.)",
                RegexOption.IGNORE_CASE).containsMatchIn(pkg)
    }
}
