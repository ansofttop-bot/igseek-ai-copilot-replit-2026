package com.igseek.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.Locale

/** Message replies go to the requesting document only. Never expose these actions to embedded pages. */
internal class DeviceBridge(private val activity: AppCompatActivity) {
    private val phone = PhoneAppSession(activity)
    fun closePhone() = phone.close()
    fun returnedToApp() = phone.returnedToApp()

    private val notifications = DeviceNotifications(activity)
    private val main = Handler(Looper.getMainLooper())
    private var notificationRequest: Request? = null
    private var recognition: Request? = null
    private var recognizer: SpeechRecognizer? = null
    private var playback: Request? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    private class Request(val data: JSONObject, private val reply: JavaScriptReplyProxy) {
        val id = data.getString("id")
        val locale: Locale get() = Locale.forLanguageTag(data.getString("locale"))
        fun send(status: String, text: String = "") {
            reply.postMessage(JSONObject().put("id", id).put("status", status).put("text", text).toString())
        }
    }

    private val askNotifications = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        notifications.markAsked()
        notificationRequest?.send(notifications.permission())
        notificationRequest = null
    }

    private val askAudio = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        val request = recognition ?: return@registerForActivityResult
        if (allowed) listen(request) else finishRecognition("not-allowed")
    }

    fun attach(view: WebView, site: Uri) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val origin = "https://${site.authority}"
        WebViewCompat.addWebMessageListener(view, "IGseekDevice", setOf(origin)) { _, message, _, mainFrame, reply ->
            if (!mainFrame) return@addWebMessageListener
            val data = runCatching { JSONObject(message.data ?: "") }.getOrNull() ?: return@addWebMessageListener
            if (data.optString("id").isBlank()) return@addWebMessageListener
            val request = Request(data, reply)
            try {
                when (data.optString("action")) {
                    "phoneResolve" -> request.send(if (phone.resolve(data.optString("goal"))) "matched" else "unmatched")
                    "phoneStart", "phoneStep", "phoneStop" -> phone.receive(data, request::send)
                    "permission" -> request.send(notifications.permission())
                    "requestPermission" -> {
                        if (Build.VERSION.SDK_INT >= 33 && notifications.permission() != "granted" && notificationRequest == null) {
                            notificationRequest = request
                            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
                        } else request.send(notifications.permission())
                    }
                    "pauseNotifications" -> { notifications.pause(); request.send("ok") }
                    "notify" -> {
                        val sent = notifications.post(data.getString("tag").take(256), data.getString("title").take(120),
                            data.getString("body").take(500), data.optLong("fireAt"))
                        request.send(if (sent) "ok" else "denied")
                    }
                    "listen" -> {
                        finishRecognition("aborted")
                        recognition = request
                        if (!SpeechRecognizer.isRecognitionAvailable(activity)) finishRecognition("service-not-allowed")
                        else if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                            listen(request)
                        else askAudio.launch(Manifest.permission.RECORD_AUDIO)
                    }
                    "stopListening" -> {
                        if (recognition?.id == data.optString("target")) {
                            if (recognizer == null || data.optBoolean("abort")) finishRecognition("aborted")
                            else recognizer?.stopListening()
                        }
                        request.send("ok")
                    }
                    "speak" -> speak(request)
                    "stopSpeaking" -> {
                        if (playback?.id == data.optString("target")) stopSpeaking()
                        request.send("ok")
                    }
                    else -> request.send("unsupported")
                }
            } catch (_: RuntimeException) {
                if (recognition === request) finishRecognition("service-not-allowed")
                else if (playback === request) stopSpeaking()
                else request.send("error")
            }
        }
    }

    private fun finishRecognition(status: String, text: String = "") {
        val request = recognition ?: return
        recognition = null
        recognizer?.destroy()
        recognizer = null
        request.send(status, text)
    }

    private fun listen(request: Request) {
        try {
            val engine = SystemSpeech.create(activity) ?: return finishRecognition("service-not-allowed")
            recognizer = engine
            engine.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
                private fun best(results: Bundle?): String {
                    val options = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION).orEmpty()
                    val script = when (request.locale.language) {
                        "ru" -> Character.UnicodeScript.CYRILLIC
                        "ar" -> Character.UnicodeScript.ARABIC
                        else -> null
                    }
                    if (script != null) options.firstOrNull { text ->
                        text.any { Character.UnicodeScript.of(it.code) == script }
                    }?.let { return it }
                    return options.firstOrNull().orEmpty()
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    if (recognition === request) request.send("partial", best(partialResults))
                }

                override fun onResults(results: Bundle?) {
                    if (recognition === request) finishRecognition("ok", best(results))
                }

                override fun onError(error: Int) {
                    if (recognition !== request) return
                    finishRecognition(when (error) {
                        SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
                        SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> "language-not-supported"
                        else -> "service-not-allowed"
                    })
                }
            })
            engine.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, request.locale.toLanguageTag())
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
            })
        } catch (_: RuntimeException) {
            finishRecognition("service-not-allowed")
        }
    }

    private fun speak(request: Request) {
        stopSpeaking()
        playback = request
        if (ttsReady) return startPlayback()
        if (tts != null) return
        tts = TextToSpeech(activity.applicationContext) { status ->
            main.post {
                val engine = tts ?: return@post
                if (status != TextToSpeech.SUCCESS) {
                    shutdown()
                    return@post
                }
                ttsReady = true
                engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String) {}
                    override fun onDone(id: String) = finishPlayback(id, "ok")
                    @Suppress("OVERRIDE_DEPRECATION")
                    override fun onError(id: String) = finishPlayback(id, "error")
                })
                startPlayback()
            }
        }
    }

    private fun startPlayback() {
        val request = playback ?: return
        val engine = tts ?: return
        if (engine.setLanguage(request.locale) < 0 ||
            engine.speak(request.data.optString("text"), TextToSpeech.QUEUE_FLUSH, null, request.id) != TextToSpeech.SUCCESS)
            finishPlayback(request.id, "error")
    }

    private fun finishPlayback(id: String, status: String) {
        main.post {
            if (playback?.id == id) {
                playback?.send(status)
                playback = null
            }
        }
    }

    private fun stopSpeaking() {
        tts?.stop()
        playback?.send("aborted")
        playback = null
    }

    fun stop() {
        finishRecognition("aborted")
        stopSpeaking()
    }

    fun shutdown() {
        closePhone()
        stop()
        tts?.shutdown()
        tts = null
        ttsReady = false
    }
}
