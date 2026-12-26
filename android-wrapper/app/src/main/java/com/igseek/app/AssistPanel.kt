package com.igseek.app

import android.Manifest
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.text.InputFilter
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.util.Locale
import kotlin.math.min
import kotlin.math.roundToInt

/** Small native sheet, shared by the real voice session and legacy assist Activity.
 * No WebView, account tokens, screenshots from intents, background microphone, or
 * persisted requests. Screen bytes reach the guest API only after explicit review. */
internal class AssistPanel(
    private val context: Context,
    private val dismiss: () -> Unit,
    private val openApp: () -> Unit,
    private val askMicrophonePermission: () -> Unit,
    private val screenExpected: Boolean
) {
    private val main = Handler(Looper.getMainLooper())
    private val ru = Locale.getDefault().language == "ru"
    private val prefs = context.getSharedPreferences("igseek_persist_prefs", Context.MODE_PRIVATE)
    private val dark = prefs.getString("igseek:theme", null) != "light"
    private val base = Color.parseColor(if (dark) "#18181B" else "#FFFFFF")
    private val textColor = Color.parseColor(if (dark) "#F4F4F5" else "#18181B")
    private val secondary = Color.parseColor(if (dark) "#B4B4BD" else "#5C5C68")
    private val soft = Color.parseColor(if (dark) "#28282D" else "#F0F0F2")
    private val border = Color.parseColor(if (dark) "#414148" else "#D9D9E1")
    private val accent = Color.parseColor(if (dark) "#F4F4F5" else "#222226")
    private val accentText = Color.parseColor(if (dark) "#18181B" else "#FFFFFF")
    private var screen: Bitmap? = null
    private var recognizer: SpeechRecognizer? = null
    private var speech: TextToSpeech? = null
    private var speechReady = false
    private var pendingSpeech = false
    private var client: AssistQuickClient? = null
    private var worker: Thread? = null
    private var disposed = false
    private var version = 0
    private var lastAnswer = ""
    internal var onSubmitForTest: ((String, Boolean) -> Unit)? = null

    private fun tr(russian: String, english: String) = if (ru) russian else english
    private fun dp(value: Int) = (value * context.resources.displayMetrics.density).roundToInt()
    private fun shape(color: Int, radius: Int = 16, stroke: Boolean = false) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radius).toFloat()
        if (stroke) setStroke(dp(1), border)
    }
    private fun label(value: String, size: Float, color: Int = textColor) = TextView(context).apply {
        text = value; textSize = size; setTextColor(color); includeFontPadding = false
    }
    private fun button(value: String, primary: Boolean = false, callback: () -> Unit) = Button(context).apply {
        text = value; isAllCaps = false; textSize = 13f
        setTextColor(if (primary) accentText else textColor)
        background = shape(if (primary) accent else soft, 15, !primary)
        minHeight = dp(48); minimumHeight = dp(48); minWidth = 0; minimumWidth = 0
        setPadding(dp(9), dp(6), dp(9), dp(6))
        setOnClickListener { callback() }
    }
    private fun line() = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
    private fun row(container: LinearLayout, vararg views: View) {
        views.forEachIndexed { index, view ->
            container.addView(view, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                if (index > 0) marginStart = dp(8)
            })
        }
    }
    private fun space(container: LinearLayout, height: Int = 10) {
        container.addView(View(context), LinearLayout.LayoutParams(1, dp(height)))
    }
    val root = FrameLayout(context).apply {
        setBackgroundColor(Color.TRANSPARENT)
        isClickable = true
        setOnClickListener { dismiss() }
    }
    private val card = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(15), dp(16), dp(14))
        background = shape(base, 26, true)
        elevation = dp(8).toFloat()
        isClickable = true; isFocusableInTouchMode = true
    }
    private val screenHolder = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
    private val thumbnail = ImageView(context).apply {
        adjustViewBounds = true; scaleType = ImageView.ScaleType.FIT_CENTER
        contentDescription = tr("Предпросмотр снимка", "Screenshot preview")
        background = shape(soft, 10)
    }
    internal val input = EditText(context).apply {
        hint = tr("Спросить IGseek", "Ask IGseek")
        textSize = 16f; setTextColor(textColor); setHintTextColor(secondary)
        minLines = 1; maxLines = 3
        setPadding(dp(14), dp(12), dp(14), dp(12))
        filters = arrayOf(InputFilter.LengthFilter(AssistQuickClient.MAX_PROMPT))
        background = shape(soft, 18, true)
        inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE or android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
    }
    internal val status = label("", 13f, secondary).apply { visibility = View.GONE; accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE }
    private val answerView = label("", 15f).apply { setTextIsSelectable(true); setLineSpacing(dp(2).toFloat(), 1f) }
    private val answerScroll = ScrollView(context).apply {
        isFillViewport = false; visibility = View.GONE
        addView(answerView, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }
    internal val micButton = button(tr("Голос", "Voice")) { listen() }
    internal val sendButton = button(tr("Спросить", "Ask"), true) { submit(input.text.toString(), false) }
    internal val screenButton = button(tr("Описать экран", "Describe screen")) { reviewScreen() }
    internal val confirmScreen = button(tr("Отправить снимок", "Send screenshot"), true) {
        val question = input.text.toString().trim().ifEmpty { tr("Опиши, что находится на моём экране.", "Describe what is on my screen.") }
        submit(question, true)
    }
    private val cancelScreen = button(tr("Отмена", "Cancel")) { hidePreview() }
    private val listenAnswer = button(tr("Озвучить", "Read aloud")) { readAnswer() }
    private val copyAnswer = button(tr("Копировать", "Copy")) {
        if (lastAnswer.isNotBlank()) {
            context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("IGseek", lastAnswer))
            showStatus(tr("Ответ скопирован.", "Answer copied."))
        }
    }
    private val replyActions = line().apply { visibility = View.GONE }
    private val stopButton = button(tr("Остановить", "Stop")) { cancelRequest() }.apply { visibility = View.GONE }

    init {
        val heading = line()
        val title = label("IGseek", 22f).apply { setTypeface(typeface, Typeface.BOLD) }
        heading.addView(title, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val close = button("✕") { dismiss() }.apply { contentDescription = tr("Закрыть", "Close") }
        heading.addView(close, LinearLayout.LayoutParams(dp(48), dp(48)))
        card.addView(heading)
        card.addView(label(tr("Быстрый режим · без входа в аккаунт", "Quick mode · guest"), 12f, secondary))
        space(card, 14)
        card.addView(input, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        space(card, 8)
        row(line().also { card.addView(it) }, micButton, sendButton)
        space(card, 8)
        row(line().also { card.addView(it) }, screenButton, button(tr("Открыть IGseek", "Open IGseek")) { openApp() })
        val consent = label(tr("Проверьте снимок. Он будет передан IGseek только после вашего подтверждения.", "Review the screenshot. It will be sent to IGseek only after your confirmation."), 12f, secondary)
        space(screenHolder, 8); screenHolder.addView(consent); space(screenHolder, 8)
        screenHolder.addView(thumbnail, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(115)))
        space(screenHolder, 6)
        row(line().also { screenHolder.addView(it) }, cancelScreen, confirmScreen)
        card.addView(screenHolder)
        space(card, 8); card.addView(status)
        card.addView(answerScroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        answerScroll.layoutParams.height = dp(min(175, context.resources.configuration.screenHeightDp / 4))
        row(replyActions, listenAnswer, copyAnswer)
        card.addView(replyActions)
        card.addView(stopButton)
        if (!screenExpected) screenButton.alpha = 0.70f
        val width = min(context.resources.displayMetrics.widthPixels - dp(22), dp(540)).coerceAtLeast(dp(180))
        // The control sheet scrolls as a whole on small screens/with IME open.
        // Leave the rest of the session window transparent.
        val scroll = ScrollView(context).apply {
            isFillViewport = false
            isVerticalScrollBarEnabled = false
            clipToPadding = false
            addView(card, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        root.addView(scroll, FrameLayout.LayoutParams(width, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply {
            bottomMargin = dp(12)
        })
        root.setPadding(0, dp(8), 0, dp(5))
        card.requestFocus()
    }

    /** Copies only Android's current session capture into private process memory. */
    fun offerScreen(bitmap: Bitmap?) {
        if (disposed || !screenExpected) return
        if (bitmap == null || bitmap.isRecycled || bitmap.width < 1 || bitmap.height < 1) {
            clearScreen(); showStatus(tr("Android не разрешил захват этого экрана.", "Android did not allow capture of this screen.")); return
        }
        clearScreen()
        // Bound memory/payload, retain no pixels on disk; don't recycle the
        // original bitmap owned by the framework.
        try {
            val scale = min(1f, 1440f / maxOf(bitmap.width, bitmap.height))
            val scaled = Bitmap.createScaledBitmap(bitmap, (bitmap.width * scale).roundToInt().coerceAtLeast(1),
                (bitmap.height * scale).roundToInt().coerceAtLeast(1), true)
            screen = if (scaled === bitmap) bitmap.copy(Bitmap.Config.ARGB_8888, false) else scaled
            screenButton.alpha = if (screen != null) 1f else 0.7f
        } catch (_: Exception) {
            clearScreen(); showStatus(tr("Снимок недоступен.", "Screenshot unavailable."))
        }
    }

    private fun clearScreen() {
        hidePreview()
        screen?.recycle(); screen = null
        screenButton.alpha = 0.7f
    }

    private fun reviewScreen() {
        if (disposed || client != null) return
        if (screen == null) {
            showStatus(if (screenExpected) tr("Снимок ещё не получен или отключён в Android.", "No screenshot yet, or disabled by Android.")
                else tr("Этот вызов не предоставляет снимок. В настройках цифрового помощника заново выберите IGseek.", "This invocation has no screenshot. Re-select IGseek in Android's digital assistant settings."))
            return
        }
        thumbnail.setImageBitmap(screen)
        screenHolder.visibility = View.VISIBLE
    }

    private fun hidePreview() {
        thumbnail.setImageDrawable(null)
        screenHolder.visibility = View.GONE
    }

    private fun showStatus(value: String) {
        if (!disposed) { status.text = value; status.visibility = View.VISIBLE }
    }

    private fun unlocked() = context.getSystemService(KeyguardManager::class.java)?.isDeviceLocked != true

    private fun submit(value: String, includeScreen: Boolean) {
        if (disposed || client != null || !unlocked()) return
        if (value.isBlank()) { showStatus(tr("Введите вопрос.", "Enter a question.")); return }
        // The text Submit button can NEVER silently include the screen.
        if (includeScreen && (screenHolder.visibility != View.VISIBLE || screen == null)) return
        val snapshot = if (includeScreen) screen?.copy(Bitmap.Config.ARGB_8888, false) ?: return else null
        onSubmitForTest?.let { it(value, includeScreen); snapshot?.recycle(); return }
        stopRecognition(); stopReading(); hidePreview()
        // Clear any retained screenshot when a request consumes it.
        if (includeScreen) clearScreen()
        context.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(input.windowToken, 0)
        val current = AssistQuickClient()
        client = current
        val token = ++version
        lastAnswer = ""; answerView.text = ""
        answerScroll.visibility = View.GONE; replyActions.visibility = View.GONE
        setRunning(true); showStatus(tr("Подождите, готовлю ответ…", "Preparing your answer…"))
        worker = Thread({
            try {
                val complete = current.ask(value, snapshot) { text ->
                    main.post {
                        if (isCurrent(token, current)) {
                            answerView.text = text
                            answerScroll.visibility = View.VISIBLE
                        }
                    }
                }
                main.post {
                    if (isCurrent(token, current)) {
                        lastAnswer = complete; answerView.text = complete
                        answerScroll.visibility = View.VISIBLE; replyActions.visibility = View.VISIBLE
                        status.visibility = View.GONE; finishRequest()
                    }
                }
            } catch (_: Exception) {
                main.post {
                    if (isCurrent(token, current)) {
                        showStatus(tr("Не удалось получить полный ответ. Попробуйте ещё раз или откройте IGseek.", "No complete answer received. Retry or open IGseek."))
                        finishRequest()
                    }
                }
            } finally { snapshot?.recycle() }
        }, "igseek-quick-answer").apply { start() }
    }

    private fun isCurrent(token: Int, current: AssistQuickClient) =
        !disposed && token == version && client === current

    private fun setRunning(running: Boolean) {
        micButton.isEnabled = !running; sendButton.isEnabled = !running
        screenButton.isEnabled = !running; confirmScreen.isEnabled = !running
        stopButton.visibility = if (running) View.VISIBLE else View.GONE
    }

    private fun finishRequest() {
        client = null; worker = null; setRunning(false)
    }

    private fun cancelRequest() {
        version++
        client?.cancel(); worker?.interrupt(); finishRequest()
        stopRecognition(); stopReading()
        showStatus(tr("Остановлено.", "Stopped."))
    }

    private fun listen() {
        if (disposed || client != null || !unlocked()) return
        if (recognizer != null) { stopRecognition(); showStatus(tr("Запись остановлена.", "Recording stopped.")); return }
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            showStatus(tr("Разрешите микрофон и нажмите «Голос» снова.", "Allow microphone access, then tap Voice again."))
            askMicrophonePermission()
            return
        }
        stopReading()
        val engine = SystemSpeech.create(context) ?: run {
            showStatus(tr("Служба распознавания речи недоступна на устройстве.", "No speech recognition service is available.")); return
        }
        recognizer = engine
        micButton.text = tr("Стоп", "Stop")
        showStatus(tr("Слушаю… · служба речи Android", "Listening… · Android speech service"))
        engine.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) { }
            override fun onBeginningOfSpeech() { }
            override fun onRmsChanged(rmsdB: Float) { }
            override fun onBufferReceived(buffer: ByteArray?) { }
            override fun onEndOfSpeech() { if (recognizer === engine) showStatus(tr("Распознаю речь…", "Transcribing…")) }
            override fun onError(error: Int) {
                if (recognizer !== engine) return
                stopRecognition()
                showStatus(tr("Речь не распознана. Можно напечатать вопрос.", "Speech was not recognized. You can type instead."))
            }
            override fun onResults(results: Bundle?) {
                if (recognizer !== engine) return
                val heard = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                stopRecognition()
                if (heard.isNullOrBlank()) showStatus(tr("Речь не распознана.", "No speech recognized."))
                else {
                    val draft = input.text.toString().trim()
                    input.setText((if (draft.isBlank()) heard else "$draft $heard").take(AssistQuickClient.MAX_PROMPT))
                    input.setSelection(input.text.length)
                    showStatus(tr("Проверьте текст и нажмите «Спросить».", "Review the transcript, then tap Ask."))
                }
            }
            override fun onPartialResults(partialResults: Bundle?) { }
            override fun onEvent(eventType: Int, params: Bundle?) { }
        })
        try { engine.startListening(SystemSpeech.request()) }
        catch (_: Exception) { stopRecognition(); showStatus(tr("Не удалось начать запись.", "Could not start recording.")) }
    }

    fun microphonePermissionChanged(allowed: Boolean) {
        showStatus(if (allowed) tr("Разрешение получено. Нажмите «Голос».", "Permission granted. Tap Voice.")
            else tr("Разрешение на микрофон не выдано.", "Microphone permission denied."))
    }

    private fun stopRecognition() {
        val old = recognizer
        recognizer = null
        runCatching { old?.cancel() }; runCatching { old?.destroy() }
        micButton.text = tr("Голос", "Voice")
    }

    private fun readAnswer() {
        if (disposed || lastAnswer.isBlank()) return
        if (pendingSpeech || speech?.isSpeaking == true) {
            stopReading(); return
        }
        if (speechReady) { play(); return }
        if (speech != null) return
        pendingSpeech = true
        listenAnswer.text = tr("Стоп", "Stop")
        speech = TextToSpeech(context.applicationContext) { result ->
            main.post {
                if (disposed) return@post
                speechReady = result == TextToSpeech.SUCCESS
                if (speechReady && pendingSpeech) play()
                else { pendingSpeech = false; listenAnswer.text = tr("Озвучить", "Read aloud") }
            }
        }
    }

    private fun play() {
        val engine = speech ?: return
        pendingSpeech = false
        if (engine.setLanguage(Locale.getDefault()) < TextToSpeech.LANG_AVAILABLE ||
            engine.speak(lastAnswer.take(min(3500, TextToSpeech.getMaxSpeechInputLength())), TextToSpeech.QUEUE_FLUSH, null, "igseek-assist-answer") != TextToSpeech.SUCCESS) {
            showStatus(tr("Озвучивание недоступно.", "Speech playback unavailable."))
            listenAnswer.text = tr("Озвучить", "Read aloud")
        } else {
            listenAnswer.text = tr("Стоп", "Stop")
            main.postDelayed(object : Runnable {
                override fun run() {
                    if (disposed || speech !== engine) return
                    if (engine.isSpeaking) main.postDelayed(this, 250)
                    else listenAnswer.text = tr("Озвучить", "Read aloud")
                }
            }, 500)
        }
    }

    private fun stopReading() {
        pendingSpeech = false
        runCatching { speech?.stop() }
        listenAnswer.text = tr("Озвучить", "Read aloud")
    }

    fun suspend() {
        version++; client?.cancel(); worker?.interrupt(); finishRequest()
        stopRecognition(); stopReading(); clearScreen()
        // Do not keep a suspended quick reply or microphone draft in recents.
        lastAnswer = ""; answerView.text = ""; input.text.clear()
        answerScroll.visibility = View.GONE; replyActions.visibility = View.GONE
        status.visibility = View.GONE
    }

    fun close() {
        if (disposed) return
        // Cancel/clear before releasing all visible content and TTS.
        suspend(); disposed = true
        lastAnswer = ""; answerView.text = ""; input.text.clear()
        runCatching { speech?.shutdown() }; speech = null
        main.removeCallbacksAndMessages(null)
    }
}
