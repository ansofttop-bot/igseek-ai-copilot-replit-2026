package com.igseek.app

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.view.WindowManager

/** Fallback for OEMs invoking the older ACTION_ASSIST / VOICE_COMMAND activity. */
class AssistOverlayActivity : Activity() {
    private var panel: AssistPanel? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (!isAssistAction(intent?.action) ||
            getSystemService(KeyguardManager::class.java)?.isDeviceLocked == true) {
            finish(); return
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        createPanel()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (!isAssistAction(intent.action) ||
            getSystemService(KeyguardManager::class.java)?.isDeviceLocked == true) {
            finish(); return
        }
        setIntent(intent)
        createPanel()
    }

    private fun createPanel() {
        panel?.close()
        panel = AssistPanel(this,
            dismiss = { finish() },
            openApp = {
                startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                finish()
            },
            askMicrophonePermission = { requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MIC_PERMISSION) },
            screenExpected = false)
        setContentView(panel!!.root)
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        if (code == MIC_PERMISSION) panel?.microphonePermissionChanged(results.firstOrNull() == PackageManager.PERMISSION_GRANTED)
    }

    override fun onStop() {
        panel?.suspend()
        super.onStop()
    }

    override fun onDestroy() {
        panel?.close()
        panel = null
        super.onDestroy()
    }

    companion object {
        private const val MIC_PERMISSION = 24
        fun isAssistAction(action: String?) = action == Intent.ACTION_ASSIST || action == Intent.ACTION_VOICE_COMMAND
        fun intent(context: Context) = Intent(context, AssistOverlayActivity::class.java).setAction(Intent.ACTION_ASSIST)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS)
    }
}

/** Permission is requested by an Activity, never granted by the session itself. */
class AssistPermissionActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) finish()
        else if (state == null) requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 24)
    }
    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        finish()
    }
}
