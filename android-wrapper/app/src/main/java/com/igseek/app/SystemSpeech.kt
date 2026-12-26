package com.igseek.app

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.ContextParams
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/** Avoid recursion if an older Android release chooses our compatibility service
 * as its default recognizer. Use the user's configured, still-installed service,
 * or a system-installed recognizer. Never select an arbitrary untrusted app. */
internal object SystemSpeech {
    fun create(context: Context): SpeechRecognizer? {
        // Prefer normal Android recognizer when the configured one is not us.
        val configured = runCatching {
            Settings.Secure.getString(context.contentResolver, "voice_recognition_service")
        }.getOrNull()?.let { ComponentName.unflattenFromString(it) }
        val providers = context.packageManager.queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0)
            .mapNotNull { it.serviceInfo }
            .filter { it.packageName != context.packageName && it.enabled && it.exported }
        val chosen = providers.firstOrNull {
            configured == ComponentName(it.packageName, it.name)
        } ?: providers.firstOrNull {
            it.applicationInfo.flags and (ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0
        } ?: return null
        return runCatching { SpeechRecognizer.createSpeechRecognizer(context, ComponentName(chosen.packageName, chosen.name)) }.getOrNull()
    }

    fun request(language: String = java.util.Locale.getDefault().toLanguageTag()): Intent =
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
}

/** The voice-service metadata of Android <= 11 requires this compatibility
 * service. Android still checks microphone permission of the calling app; we
 * also fail closed if ours is missing and forward with caller attribution on
 * Android 12+. It never opens AudioRecord or listens outside a recognition request. */
class IGseekRecognitionService : RecognitionService() {
    private var engine: SpeechRecognizer? = null
    private var caller: Callback? = null

    override fun onStartListening(recognizerIntent: Intent, listener: Callback) {
        if (caller != null) {
            runCatching { listener.error(SpeechRecognizer.ERROR_RECOGNIZER_BUSY) }
            return
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            runCatching { listener.error(SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) }
            return
        }
        val attributed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            runCatching {
                createContext(ContextParams.Builder().setNextAttributionSource(listener.callingAttributionSource).build())
            }.getOrNull()
        } else this
        val current = attributed?.let { SystemSpeech.create(it) }
        if (current == null) {
            runCatching { listener.error(SpeechRecognizer.ERROR_CLIENT) }
            return
        }
        engine = current
        caller = listener
        fun forward(action: () -> Unit) {
            if (caller !== listener) return
            try { action() } catch (_: Exception) { clear() }
        }
        current.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) { forward { listener.readyForSpeech(params ?: Bundle()) } }
            override fun onBeginningOfSpeech() { forward { listener.beginningOfSpeech() } }
            override fun onRmsChanged(rmsdB: Float) { forward { listener.rmsChanged(rmsdB) } }
            override fun onBufferReceived(buffer: ByteArray?) { /* Do not forward raw audio. */ }
            override fun onEndOfSpeech() { forward { listener.endOfSpeech() } }
            override fun onError(error: Int) { forward { listener.error(error) }; clear() }
            override fun onResults(results: Bundle?) { forward { listener.results(results ?: Bundle()) }; clear() }
            override fun onPartialResults(partialResults: Bundle?) { forward { listener.partialResults(partialResults ?: Bundle()) } }
            override fun onEvent(eventType: Int, params: Bundle?) { }
        })
        try {
            // Pass only the ordinary language/model settings, not audio URIs,
            // callbacks, arbitrary extras or any external intent target.
            val safe = SystemSpeech.request(recognizerIntent.getStringExtra(RecognizerIntent.EXTRA_LANGUAGE)
                ?.take(40) ?: java.util.Locale.getDefault().toLanguageTag())
            current.startListening(safe)
        } catch (_: Exception) {
            runCatching { listener.error(SpeechRecognizer.ERROR_CLIENT) }
            clear()
        }
    }

    override fun onStopListening(listener: Callback) {
        if (caller === listener) runCatching { engine?.stopListening() }
    }

    override fun onCancel(listener: Callback) { if (caller === listener) clear() }
    override fun onDestroy() { clear(); super.onDestroy() }

    private fun clear() {
        caller = null
        val active = engine
        engine = null
        runCatching { active?.cancel() }
        runCatching { active?.destroy() }
    }
}
