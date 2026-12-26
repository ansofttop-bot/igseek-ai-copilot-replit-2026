package com.igseek.app

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.view.View
import android.view.WindowManager

/** The system owns activation and capture; this service does not continuously listen. */
class IGseekVoiceService : VoiceInteractionService()

class IGseekVoiceSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = IGseekVoiceSession(this)
}

internal class IGseekVoiceSession(private val appContext: Context) : VoiceInteractionSession(appContext) {
    private var panel: AssistPanel? = null
    private var visible = false
    private var screenshotRequested = false
    private var creationAuthorized = false

    override fun onCreateContentView(): View = android.widget.FrameLayout(appContext)

    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        panel?.close()
        panel = null
        visible = true
        creationAuthorized = appContext.getSystemService(KeyguardManager::class.java)?.isDeviceLocked != true
        screenshotRequested = creationAuthorized &&
            showFlags and (SHOW_WITH_ASSIST or SHOW_WITH_SCREENSHOT) == (SHOW_WITH_ASSIST or SHOW_WITH_SCREENSHOT) &&
            disabledShowContext and (SHOW_WITH_ASSIST or SHOW_WITH_SCREENSHOT) == 0 &&
            userDisabledShowContext and (SHOW_WITH_ASSIST or SHOW_WITH_SCREENSHOT) == 0
        if (!creationAuthorized) {
            // No assistance, microphone or context while the device is locked.
            visible = false
            hide()
            return
        }
        val fresh = AssistPanel(appContext,
            dismiss = { hide() },
            openApp = {
                try { appContext.startActivity(Intent(appContext, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                catch (_: Exception) { /* Keep guest panel usable. */ }
                hide()
            },
            askMicrophonePermission = {
                try { appContext.startActivity(Intent(appContext, AssistPermissionActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                catch (_: Exception) { /* The panel already explains the permission requirement. */ }
                hide()
            },
            screenExpected = screenshotRequested
        )
        panel = fresh
        setContentView(fresh.root)
        window.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
            addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            setDimAmount(0.20f)
        }
    }

    // Android requires the assist-context flag alongside screenshot capture.
    // Ignore its hierarchy/metadata callbacks completely; only an explicitly
    // confirmed screenshot can be transmitted.
    override fun onHandleAssist(data: Bundle?, structure: android.app.assist.AssistStructure?, content: android.app.assist.AssistContent?) { }
    override fun onHandleAssistSecondary(data: Bundle?, structure: android.app.assist.AssistStructure?, content: android.app.assist.AssistContent?, index: Int, count: Int) { }
    override fun onHandleScreenshot(screenshot: Bitmap?) {
        // Only accept the current session's system-delivered screenshot. Never
        // fall back to MediaProjection/accessibility, or accept an Intent extra.
        if (visible && screenshotRequested && creationAuthorized) panel?.offerScreen(screenshot)
    }

    override fun onHide() {
        visible = false
        screenshotRequested = false
        creationAuthorized = false
        panel?.close()
        panel = null
        super.onHide()
    }

    override fun onDestroy() {
        visible = false
        screenshotRequested = false
        creationAuthorized = false
        panel?.close()
        panel = null
        super.onDestroy()
    }

    override fun onBackPressed() { hide() }
}
