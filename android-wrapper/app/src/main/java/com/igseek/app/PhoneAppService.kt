package com.igseek.app

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.PowerManager
import android.provider.Settings
import android.accessibilityservice.AccessibilityServiceInfo
import android.view.accessibility.AccessibilityWindowInfo as Win
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.WindowManager.LayoutParams
import android.view.accessibility.AccessibilityEvent
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** No accessibility event subscription while idle. The service never sends network requests. */
class PhoneAppService : AccessibilityService() {
    companion object {
        internal var connected: PhoneAppService? = null
            private set

        internal fun panelFlags(privateContent: Boolean): Int =
            LayoutParams.FLAG_NOT_FOCUSABLE or LayoutParams.FLAG_NOT_TOUCH_MODAL or
                (if (privateContent) LayoutParams.FLAG_SECURE else 0)
    }

    private val overlayManager by lazy { getSystemService(WINDOW_SERVICE) as WindowManager }
    private var panel: LinearLayout? = null
    private var panelPrivate = true
    private var session: PhoneAppSession? = null
    private var target = ""
    private var entered = false
    private var imePackage: String? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        connected = this
    }

    internal fun begin(owner: PhoneAppSession, pkg: String) {
        check(session == null)
        session = owner
        target = pkg
        entered = false
        imePackage = runCatching { Settings.Secure.getString(contentResolver,
            Settings.Secure.DEFAULT_INPUT_METHOD)?.let { ComponentName.unflattenFromString(it)?.packageName } }.getOrNull()
        serviceInfo = serviceInfo.apply {
            eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or
                AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED or AccessibilityEvent.TYPE_VIEW_SCROLLED or
                AccessibilityEvent.TYPE_VIEW_TEXT_CHANGED or AccessibilityEvent.TYPE_VIEW_FOCUSED
            flags = flags or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
        }
    }

    internal fun end(owner: PhoneAppSession) {
        if (session !== owner) return
        session = null
        target = ""
        imePackage = null
        panel?.let { runCatching { overlayManager.removeViewImmediate(it) } }
        panel = null
        runCatching { serviceInfo = serviceInfo.apply { eventTypes = 0; flags = flags and AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS.inv() } }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val owner = session ?: return
        val pkg = event?.packageName?.toString() ?: return
        if (pkg == target) {
            entered = true
            // Use the event only as a wakeup. Reading its source could leak text and
            // a stale event must never become the target of an action.
            owner.screenChanged()
        }
        // Ignore the panel itself. A foreground switch invalidates all pending approvals.
        else if (entered && pkg != packageName && event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED &&
            runCatching { rootInActiveWindow?.packageName?.toString() }.getOrNull() != target) {
            // A real keyboard may transiently own focus. Never inspect it, and do not treat
            // another active application/permission dialog as a keyboard transition.
            val active = runCatching { rootInActiveWindow?.packageName?.toString() }.getOrNull()
            if (pkg != imePackage || (active != null && active != imePackage)) owner.interrupted()
        }
    }

    internal fun screen(owner: PhoneAppSession, id: Int = -1) = runCatching {
        if (owner !== session || getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != false ||
            getSystemService(PowerManager::class.java)?.isInteractive != true) return@runCatching null
        val active = rootInActiveWindow ?: return@runCatching null
        val root = when (active.packageName?.toString()) {
            target -> active
            imePackage -> {
                if (imePackage.isNullOrEmpty()) return@runCatching null
                val layers = getWindows().sortedByDescending { it.layer }
                val top = layers.firstOrNull { it.type != Win.TYPE_ACCESSIBILITY_OVERLAY }
                    ?: return@runCatching null
                if (top.type != Win.TYPE_INPUT_METHOD) return@runCatching null
                val editor = layers.firstOrNull { it.type != Win.TYPE_ACCESSIBILITY_OVERLAY &&
                    it.type != Win.TYPE_INPUT_METHOD } ?: return@runCatching null
                if (editor.type != Win.TYPE_APPLICATION || !editor.isFocused) return@runCatching null
                editor.root?.takeIf { it.packageName?.toString() == target } ?: return@runCatching null
            }
            else -> return@runCatching null
        }
        entered = true
        PhoneScreen.read(root, target, id)
    }.getOrNull()

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    /**
     * The ordinary status contains only fixed local copy, never screen text, app names,
     * entered text, or account details. It can therefore appear in a user recording
     * instead of letting Android render the entire secure window as a black rectangle.
     */
    internal fun showProgress(owner: PhoneAppSession, executing: Boolean = false, waiting: Boolean = false) =
        showPanel(owner, "IGseek Action", when {
            executing -> "Выполняю действие…"
            waiting -> "Жду изменения на экране…"
            else -> "Анализирую экран…"
        },
            privateContent = false)

    /** Approval/notice panels stay secure. Screen-derived details are never recordable here. */
    internal fun show(owner: PhoneAppSession, title: String, text: String, primary: String? = null,
                      run: (() -> Unit)? = null) =
        showPanel(owner, title, text, primary, run, privateContent = true)

    /** Non-focusable so that inspection still addresses the app. No full-screen touch interception. */
    private fun showPanel(owner: PhoneAppSession, title: String, text: String, primary: String? = null,
                          run: (() -> Unit)? = null, privateContent: Boolean) {
        if (session !== owner) return
        // Never unset FLAG_SECURE on a view that may still hold private text.
        // Destroy the previous window before creating one with different flags.
        if (panel != null && panelPrivate != privateContent) {
            panel?.let { overlayManager.removeViewImmediate(it) }
            panel = null
        }
        panelPrivate = privateContent
        val box = panel ?: LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(8))
            background = GradientDrawable().apply {
                setColor(Color.rgb(21, 21, 24))
                cornerRadius = dp(22).toFloat()
                setStroke(dp(1), Color.rgb(67, 67, 73))
            }
            val params = LayoutParams(
                minOf(resources.displayMetrics.widthPixels - dp(24), dp(480)), LayoutParams.WRAP_CONTENT,
                LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                panelFlags(privateContent),
                PixelFormat.TRANSLUCENT
            ).apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL; y = dp(14) }
            overlayManager.addView(this, params)
            panel = this
        }
        box.removeAllViews()
        box.addView(TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            this.text = title
        })
        val body = TextView(this).apply {
            setTextColor(Color.rgb(222, 222, 228))
            textSize = 14f
            setPadding(0, dp(8), 0, dp(6))
            this.text = text
        }
        val maxHeight = minOf(dp(200), resources.displayMetrics.heightPixels / 3)
        body.measure(View.MeasureSpec.makeMeasureSpec(box.layoutParams.width - dp(32), View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
        box.addView(ScrollView(this).apply { addView(body) }, LinearLayout.LayoutParams(
            LayoutParams.MATCH_PARENT, minOf(body.measuredHeight, maxHeight)))
        val buttons = LinearLayout(this).apply { gravity = Gravity.END }
        fun button(label: String, main: Boolean, click: () -> Unit) {
            buttons.addView(Button(this, null, android.R.attr.borderlessButtonStyle).apply {
                this.text = label
                isAllCaps = false
                textSize = 14f
                setTextColor(if (main) Color.WHITE else Color.rgb(255, 138, 142))
                filterTouchesWhenObscured = true
                setOnClickListener {
                    if (session === owner && isAttachedToWindow) {
                        runCatching { click() }.onFailure { owner.close("error") }
                    }
                }
            })
        }
        button("Стоп", false) { owner.close() }
        if (primary != null && run != null) button(primary, true, run)
        box.addView(buttons)
    }

    override fun onInterrupt() { session?.close() }
    override fun onUnbind(intent: Intent?): Boolean {
        disconnect()
        return super.onUnbind(intent)
    }
    private fun disconnect() {
        session?.close()
        if (connected === this) connected = null
    }
    override fun onDestroy() {
        disconnect()
        super.onDestroy()
    }
}
