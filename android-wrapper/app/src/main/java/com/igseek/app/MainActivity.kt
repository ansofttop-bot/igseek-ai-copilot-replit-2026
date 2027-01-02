package com.igseek.app

import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import androidx.activity.result.contract.ActivityResultContracts
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.*
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : AppCompatActivity() {

    private val deviceBridge by lazy { DeviceBridge(this) }
    private lateinit var webView: WebView
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var activePopupDialog: Dialog? = null
    private var activePopupWebView: WebView? = null

    /** Root container: the WebView plus the launch overlay that hides the hand-off. */
    private lateinit var rootLayout: FrameLayout
    private var splashOverlay: View? = null
    private var splashHidden = false
    private var pageLoaded = false
    private var bodyBg: Int = Color.BLACK
    private var pendingAudio: PermissionRequest? = null
    private val requestAudio = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        val request = pendingAudio ?: return@registerForActivityResult
        pendingAudio = null
        if (allowed && isAppOrigin(request.origin) && isAppOrigin(Uri.parse(webView.url ?: ""))) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
        } else request.deny()
    }

    private var biometricLockOverlay: View? = null
    private var biometricLockStatus: TextView? = null
    private var biometricPromptActive = false
    private var biometricUnlocked = false
    private var initialResumeHandled = false
    private var shouldRequireUnlockOnResume = false

    private fun biometricAuthenticators(): Int =
        BiometricManager.Authenticators.BIOMETRIC_STRONG or
            BiometricManager.Authenticators.DEVICE_CREDENTIAL

    private fun canAuthenticateBiometrics(): Boolean =
        BiometricManager.from(this).canAuthenticate(biometricAuthenticators()) ==
            BiometricManager.BIOMETRIC_SUCCESS

    private fun isBiometricLockEnabled(): Boolean =
        themePrefs.getString(BIOMETRIC_LOCK_KEY, "0") == "1"

    private fun disableUnavailableBiometricLock() {
        themePrefs.edit().putString(BIOMETRIC_LOCK_KEY, "0").apply()
        biometricUnlocked = true
        shouldRequireUnlockOnResume = false
    }

    private fun buildBiometricLockOverlay(): View {
        val dark = isDarkThemeChosen()
        val bg = themeBackground(dark)
        val fg = Color.parseColor(if (dark) "#F7F7F7" else "#09090B")
        val muted = Color.parseColor(if (dark) "#B3B3B3" else "#71717A")
        val accent = Color.parseColor(if (dark) "#E52430" else "#09090B")
        val pad = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, 28f, resources.displayMetrics
        ).toInt()

        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(pad, pad, pad, pad)
        }

        val title = TextView(this).apply {
            text = "IGseek"
            setTextColor(fg)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 25f)
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
        }

        val subtitle = TextView(this).apply {
            text = "App locked"
            setTextColor(fg)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            gravity = Gravity.CENTER
        }

        val description = TextView(this).apply {
            text = "Confirm your identity to continue"
            setTextColor(muted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            gravity = Gravity.CENTER
        }

        val status = TextView(this).apply {
            text = "Use fingerprint, face or device PIN"
            setTextColor(muted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            gravity = Gravity.CENTER
        }
        biometricLockStatus = status

        val unlock = TextView(this).apply {
            text = "Unlock IGseek"
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setPadding(pad, pad / 2, pad, pad / 2)
            setBackgroundColor(accent)
            isClickable = true
            isFocusable = true
            setOnClickListener { promptBiometricUnlock() }
        }

        fun spacer(heightDp: Float): View = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_DIP, heightDp, resources.displayMetrics
                ).toInt()
            )
        }

        column.addView(title)
        column.addView(spacer(10f))
        column.addView(subtitle)
        column.addView(spacer(6f))
        column.addView(description)
        column.addView(spacer(18f))
        column.addView(status)
        column.addView(spacer(18f))
        column.addView(unlock, LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ))

        return FrameLayout(this).apply {
            setBackgroundColor(bg)
            isClickable = true
            isFocusable = true
            addView(column, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ))
        }
    }

    private fun showBiometricLock() {
        if (!isBiometricLockEnabled()) {
            biometricUnlocked = true
            return
        }
        if (!canAuthenticateBiometrics()) {
            disableUnavailableBiometricLock()
            return
        }
        biometricUnlocked = false
        if (biometricLockOverlay == null) {
            val overlay = buildBiometricLockOverlay()
            biometricLockOverlay = overlay
            rootLayout.addView(overlay, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ))
        }
        promptBiometricUnlock()
    }

    private fun promptBiometricUnlock() {
        if (biometricPromptActive || biometricLockOverlay == null) return
        if (!isBiometricLockEnabled() || !canAuthenticateBiometrics()) {
            disableUnavailableBiometricLock()
            dismissBiometricLock()
            return
        }

        biometricPromptActive = true
        biometricLockStatus?.text = "Waiting for biometric confirmation…"

        val prompt = BiometricPrompt(
            this,
            ContextCompat.getMainExecutor(this),
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    biometricPromptActive = false
                    biometricUnlocked = true
                    shouldRequireUnlockOnResume = false
                    dismissBiometricLock()
                }

                override fun onAuthenticationFailed() {
                    biometricLockStatus?.text = "Not recognized. Try again."
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    biometricPromptActive = false
                    biometricLockStatus?.text = "$errString · Tap Unlock IGseek to retry"
                }
            }
        )

        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock IGseek")
            .setSubtitle("Confirm your identity to continue")
            .setAllowedAuthenticators(biometricAuthenticators())
            .build()

        try {
            prompt.authenticate(promptInfo)
        } catch (_: Exception) {
            biometricPromptActive = false
            biometricLockStatus?.text = "Biometric unlock unavailable. Tap to retry."
        }
    }

    private fun dismissBiometricLock() {
        val overlay = biometricLockOverlay ?: return
        biometricLockOverlay = null
        biometricLockStatus = null
        overlay.animate()
            .alpha(0f)
            .setDuration(140L)
            .withEndAction {
                try {
                    rootLayout.removeView(overlay)
                } catch (_: Exception) {
                }
            }
            .start()
    }

    private inner class NativeStorageBridge(context: Context) {
        private val prefs = context.applicationContext.getSharedPreferences(
            "igseek_persist_prefs",
            Context.MODE_PRIVATE
        )

        @JavascriptInterface
        fun getItem(key: String?): String? {
            if (key.isNullOrEmpty()) return null
            return prefs.getString(key, null)
        }

        @JavascriptInterface
        fun setItem(key: String?, value: String?) {
            if (key.isNullOrEmpty()) return
            if (key == "igseek:theme") {
                setTheme(value)
                return
            }
            prefs.edit().putString(key, value ?: "").apply()
        }

        @JavascriptInterface
        fun setTheme(theme: String?) {
            if (theme != "dark" && theme != "light") return
            prefs.edit().putString("igseek:theme", theme).apply()
            runOnUiThread {
                if (!isFinishing && !isDestroyed) applyWindowChrome()
            }
        }

        @JavascriptInterface
        fun removeItem(key: String?) {
            if (key.isNullOrEmpty()) return
            prefs.edit().remove(key).commit()
        }

        /** Tells the web build that it is running inside the APK (native shell mode). */
        @JavascriptInterface
        fun canUseBiometrics(): Boolean =
            this@MainActivity.canAuthenticateBiometrics()

        @JavascriptInterface
        fun getRuntime(): String = "apk"

        /**
         * Launch action queued by the home-screen widget ("new_chat"). The web
         * build polls this once per load / resume and clears it, so a widget tap
         * while the app is closed still lands on a fresh chat.
         */
        @JavascriptInterface
        fun getWidgetAction(): String {
            val action = themePrefs.getString(WIDGET_ACTION_KEY, null) ?: return ""
            themePrefs.edit().remove(WIDGET_ACTION_KEY).apply()
            return action
        }

        /**
         * Called by the site as soon as the first real frame is painted.
         * Only then the launch overlay is removed, so the user sees the finished
         * interface instead of a white flash between the launcher and the page.
         */
        @JavascriptInterface
        fun pageReady() {
            runOnUiThread { hideSplash() }
        }
    }

    private lateinit var nativeBridge: NativeStorageBridge

    private val targetUrl: String by lazy { getString(R.string.app_web_url) }

    private fun isAppOrigin(uri: Uri): Boolean {
        val site = Uri.parse(targetUrl)
        return uri.scheme == "https" && uri.host == site.host &&
            (if (uri.port == -1) 443 else uri.port) == (if (site.port == -1) 443 else site.port)
    }

    private val themePrefs: SharedPreferences
        get() = getSharedPreferences("igseek_persist_prefs", Context.MODE_PRIVATE)

    private fun isDarkThemeChosen(): Boolean =
        themePrefs.getString("igseek:theme", null) != "light"

    private fun themeBackground(dark: Boolean): Int =
        getColor(if (dark) R.color.igseek_launch_bg_dark else R.color.igseek_launch_bg)

    /**
     * Window chrome follows the same palette as the web build, so the status and
     * navigation bars do not change colour at the moment the WebView takes over.
     */
    private fun applyWindowChrome() {
        val dark = isDarkThemeChosen()
        bodyBg = themeBackground(dark)
        window.setBackgroundDrawable(ColorDrawable(bodyBg))
        window.decorView.setBackgroundColor(bodyBg)
        if (::rootLayout.isInitialized) rootLayout.setBackgroundColor(bodyBg)
        if (::webView.isInitialized) webView.setBackgroundColor(bodyBg)
        splashOverlay?.setBackgroundColor(bodyBg)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) window.navigationBarDividerColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
            window.isStatusBarContrastEnforced = false
            window.decorView.isForceDarkAllowed = false
        }
        window.statusBarColor = bodyBg
        window.navigationBarColor = if (!dark && Build.VERSION.SDK_INT < 26) Color.BLACK else bodyBg
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    private fun installAppViewport(root: View) {
        // Fill short-edge display cutouts with the app background; keep controls
        // out of the physical cutout via the root insets listener below.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            // Union (maximum per edge) keeps the keyboard and navigation height
            // from being counted twice. The WebView consumes only the remaining area.
            val safe = insets.getInsets(
                WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.systemBars()
            )
            if (view.paddingLeft != safe.left || view.paddingTop != safe.top ||
                view.paddingRight != safe.right || view.paddingBottom != safe.bottom) {
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            }
            // Do not pass an inset we already handled on to newer WebViews a second time.
            insets.inset(safe.left, safe.top, safe.right, safe.bottom)
        }
        WindowCompat.getInsetsController(window, window.decorView).show(WindowInsetsCompat.Type.systemBars())
    }

    /**
     * Launch overlay painted in the app colours: it looks exactly like the native
     * splash screen, so the hand-off to the WebView stays invisible for the user.
     */
    private fun buildSplashOverlay(): View {
        val dark = isDarkThemeChosen()
        val bg = themeBackground(dark)
        val fg = Color.parseColor(if (dark) "#F7F7F7" else "#09090B")
        val muted = Color.parseColor(if (dark) "#B3B3B3" else "#71717A")

        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val wordmark = TextView(this).apply {
            text = "IGseek"
            setTextColor(fg)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 28f)
            typeface = android.graphics.Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            letterSpacing = -0.02f
        }

        val caption = TextView(this).apply {
            text = "AI copilot for creators & builders"
            setTextColor(muted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            gravity = Gravity.CENTER
        }

        val spinner = ProgressBar(this).apply {
            indeterminateTintList = android.content.res.ColorStateList.valueOf(
                Color.parseColor(if (dark) "#E52430" else "#09090B")
            )
            val sizePx = TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, 22f, resources.displayMetrics
            ).toInt()
            layoutParams = LinearLayout.LayoutParams(sizePx, sizePx).apply {
                topMargin = TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_DIP, 22f, resources.displayMetrics
                ).toInt()
            }
        }

        val captionParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply {
            topMargin = TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, 6f, resources.displayMetrics
            ).toInt()
        }

        column.addView(wordmark)
        column.addView(caption, captionParams)
        column.addView(spinner)

        return FrameLayout(this).apply {
            setBackgroundColor(bg)
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            addView(column)
            isClickable = true
        }
    }

    private fun hideSplash() {
        if (splashHidden) return
        splashHidden = true
        val overlay = splashOverlay ?: return
        splashOverlay = null
        overlay.animate()
            .alpha(0f)
            .setDuration(180L)
            .withEndAction {
                try {
                    rootLayout.removeView(overlay)
                } catch (_: Exception) {
                }
            }
            .start()
    }

    private fun storeWidgetAction(action: String?) {
        if (action.isNullOrBlank()) return
        themePrefs.edit().putString(WIDGET_ACTION_KEY, action).apply()
        nudgeWidgetAction()
    }

    private fun nudgeWidgetAction() {
        if (!pageLoaded) return
        try {
            webView.evaluateJavascript(
                "(function(){try{window.__igseekWidgetPoll&&window.__igseekWidgetPoll()}catch(e){}})()",
                null,
            )
        } catch (_: Exception) {
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureSettings(settings: WebSettings, isPopup: Boolean = false) {
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            loadWithOverviewMode = true
            useWideViewPort = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            // The web build renders its own light/dark palette. On a dark-mode
            // phone the platform otherwise applies "algorithmic darkening" to
            // the page: it skips the gradient header but dims every solid
            // surface below it, which reads as an eclipse/shadow. Opt out.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                isAlgorithmicDarkeningAllowed = false
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                @Suppress("DEPRECATION")
                forceDark = WebSettings.FORCE_DARK_OFF
            }
            val cleanUa = userAgentString
                .replace("; wv", "")
                .replace("wv;", "")
                .replace(Regex("""Version/\d+(?:\.\d+)?\s*"""), "")
                .replace(Regex("""\s+"""), " ")
                .trim()
            userAgentString = if (isPopup) {
                cleanUa
            } else if (!cleanUa.contains("IGseekAndroidApp")) {
                "$cleanUa IGseekAndroidApp/1.0"
            } else {
                cleanUa
            }
        }
    }

    private fun handleNonHttpScheme(url: String?, targetView: WebView?): Boolean {
        if (url.isNullOrBlank()) return false
        val lower = url.lowercase()
        // Third-party pages must not inherit the main window's storage bridge.
        if (targetView === webView && !isAppOrigin(Uri.parse(url))) {
            if (lower.startsWith("https://") || lower.startsWith("mailto:") || lower.startsWith("tel:")) {
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
            }
            return true
        }
        if (
            lower.startsWith("http://") ||
            lower.startsWith("https://") ||
            lower.startsWith("about:") ||
            lower.startsWith("blob:") ||
            lower.startsWith("data:") ||
            lower.startsWith("javascript:")
        ) {
            return false
        }
        if (lower.startsWith("intent:")) {
            try {
                val intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                val fallbackUrl = intent.getStringExtra("browser_fallback_url")
                val dataStr = intent.dataString
                val innerWebUrl = when {
                    !dataStr.isNullOrBlank() && (dataStr.startsWith("http://", true) || dataStr.startsWith("https://", true)) -> dataStr
                    !fallbackUrl.isNullOrBlank() && (fallbackUrl.startsWith("http://", true) || fallbackUrl.startsWith("https://", true)) -> fallbackUrl
                    else -> null
                }
                if (innerWebUrl != null) {
                    targetView?.loadUrl(innerWebUrl)
                    return true
                }
                startActivity(intent)
                return true
            } catch (_: Exception) {
                return true
            }
        }
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            startActivity(intent)
            true
        } catch (_: Exception) {
            true
        }
    }

    private fun openInAppPopup(resultMsg: Message?): Boolean {
        val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false

        activePopupDialog?.dismiss()
        activePopupDialog = null
        activePopupWebView = null

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(bodyBg)
        }

        val titleView = TextView(this).apply {
            text = "IGseek"
            setTextColor(if (isDarkThemeChosen()) Color.WHITE else Color.BLACK)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val closeBtn = ImageButton(this).apply {
            setImageResource(android.R.drawable.ic_menu_close_clear_cancel)
            setColorFilter(if (isDarkThemeChosen()) Color.WHITE else Color.BLACK)
            setBackgroundColor(Color.TRANSPARENT)
            contentDescription = "Close"
            val sizePx = TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, 40f, resources.displayMetrics
            ).toInt()
            layoutParams = LinearLayout.LayoutParams(sizePx, sizePx)
        }

        val headerPad = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, 12f, resources.displayMetrics
        ).toInt()
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(headerPad, headerPad / 2, headerPad / 2, headerPad / 2)
            setBackgroundColor(bodyBg)
            addView(titleView)
            addView(closeBtn)
        }

        val popupWebView = WebView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            configureSettings(settings, isPopup = true)
            setBackgroundColor(bodyBg)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
        }

        val dialog = Dialog(this, if (isDarkThemeChosen()) android.R.style.Theme_DeviceDefault_NoActionBar else android.R.style.Theme_DeviceDefault_Light_NoActionBar)
        closeBtn.setOnClickListener {
            dialog.dismiss()
        }

        popupWebView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                return handleNonHttpScheme(request?.url?.toString(), view)
            }

            @Deprecated("Deprecated in Java")
            override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                return handleNonHttpScheme(url, view)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val pageTitle = view?.title?.takeIf { it.isNotBlank() }
                if (pageTitle != null) {
                    titleView.text = pageTitle
                }
            }
        }

        popupWebView.webChromeClient = object : WebChromeClient() {
            override fun onCloseWindow(window: WebView?) {
                dialog.dismiss()
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                nestedResultMsg: Message?
            ): Boolean {
                val hitUrl = view?.hitTestResult?.extra
                if (!hitUrl.isNullOrBlank() && !handleNonHttpScheme(hitUrl, popupWebView)) {
                    popupWebView.loadUrl(hitUrl)
                    return false
                }
                return openInAppPopup(nestedResultMsg)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                return startFileChooser(filePathCallback, fileChooserParams)
            }
        }

        dialog.setOnDismissListener {
            try {
                CookieManager.getInstance().flush()
            } catch (_: Exception) {
            }
            try {
                (popupWebView.parent as? ViewGroup)?.removeView(popupWebView)
                popupWebView.destroy()
            } catch (_: Exception) {
            }
            if (activePopupDialog === dialog) {
                activePopupDialog = null
                activePopupWebView = null
            }
        }

        container.addView(header)
        container.addView(popupWebView)
        dialog.setContentView(container)

        activePopupDialog = dialog
        activePopupWebView = popupWebView
        dialog.show()

        transport.webView = popupWebView
        resultMsg.sendToTarget()
        return true
    }

    private fun startFileChooser(
        filePathCallback: ValueCallback<Array<Uri>>?,
        fileChooserParams: WebChromeClient.FileChooserParams?
    ): Boolean {
        fileUploadCallback?.onReceiveValue(null)
        fileUploadCallback = filePathCallback

        val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
            type = "*/*"
        }
        return try {
            startActivityForResult(intent, 1001)
            true
        } catch (_: Exception) {
            fileUploadCallback = null
            false
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Old installations may still have the explicit MainActivity component
        // cached as the assistant. Forward only these two legacy actions.
        if (AssistOverlayActivity.isAssistAction(intent?.action)) {
            startActivity(AssistOverlayActivity.intent(this))
            finish()
            return
        }

        nativeBridge = NativeStorageBridge(this)
        applyWindowChrome()

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)

        webView = WebView(this).apply {
            configureSettings(settings, isPopup = false)
            addJavascriptInterface(nativeBridge, "IGseekNativeBridge")
            deviceBridge.attach(this, Uri.parse(targetUrl))
            cookieManager.setAcceptThirdPartyCookies(this, true)

            // Same background as the page: no white flash while the first frame is drawn.
            setBackgroundColor(bodyBg)
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            val debuggable = (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
            WebView.setWebContentsDebuggingEnabled(debuggable)

            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    return handleNonHttpScheme(request?.url?.toString(), view)
                }

                @Deprecated("Deprecated in Java")
                override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean {
                    return handleNonHttpScheme(url, view)
                }

                override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                    deviceBridge.closePhone()
                    deviceBridge.stop()
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    pageLoaded = true
                    nudgeWidgetAction()
                    // Fallback in case the site could not reach the JS bridge in time.
                    view?.postDelayed({ hideSplash() }, 350L)
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    super.onReceivedError(view, request, error)
                    // Never leave the user stuck on the launch overlay when offline.
                    if (request?.isForMainFrame == true) hideSplash()
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    if (pendingAudio != null || !isAppOrigin(request.origin) ||
                        !isAppOrigin(Uri.parse(webView.url ?: "")) ||
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources) {
                        request.deny()
                        return
                    }
                    pendingAudio = request
                    requestAudio.launch(android.Manifest.permission.RECORD_AUDIO)
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    if (pendingAudio === request) pendingAudio = null
                }

                override fun onCreateWindow(
                    view: WebView?,
                    isDialog: Boolean,
                    isUserGesture: Boolean,
                    resultMsg: Message?
                ): Boolean {
                    return openInAppPopup(resultMsg)
                }

                // Handle file uploads (photo / attachments)
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    return startFileChooser(filePathCallback, fileChooserParams)
                }
            }

        }

        rootLayout = FrameLayout(this).apply {
            setBackgroundColor(bodyBg)
        }
        rootLayout.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )

        // Painted immediately, removed only once the web build reports a rendered frame.
        val overlay = buildSplashOverlay()
        splashOverlay = overlay
        rootLayout.addView(overlay)

        installAppViewport(rootLayout)
        setContentView(rootLayout)
        ViewCompat.requestApplyInsets(rootLayout)
        // A home-screen widget launch ("New chat") is queued before the page
        // loads; the web build consumes it through the JS bridge once mounted.
        storeWidgetAction(intent?.getStringExtra(EXTRA_WIDGET_ACTION))
        webView.loadUrl(targetUrl)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (AssistOverlayActivity.isAssistAction(intent.action)) {
            startActivity(AssistOverlayActivity.intent(this))
            return
        }
        setIntent(intent)
        storeWidgetAction(intent.getStringExtra(EXTRA_WIDGET_ACTION))
    }

    internal fun canStartPhoneTask() = biometricUnlocked && biometricLockOverlay == null && hasWindowFocus()

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) deviceBridge.returnedToApp()
        if (!::rootLayout.isInitialized) return
        applyWindowChrome()
        if (!initialResumeHandled) {
            initialResumeHandled = true
            if (isBiometricLockEnabled()) showBiometricLock() else biometricUnlocked = true
        } else if (shouldRequireUnlockOnResume) {
            shouldRequireUnlockOnResume = false
            if (isBiometricLockEnabled()) showBiometricLock() else biometricUnlocked = true
        }
    }

    override fun onPause() {
        super.onPause()
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        if (::webView.isInitialized) deviceBridge.shutdown()
        super.onDestroy()
    }

    override fun onStop() {
        if (::webView.isInitialized) deviceBridge.stop()
        if (
            biometricUnlocked &&
            isBiometricLockEnabled() &&
            !biometricPromptActive &&
            biometricLockOverlay == null
        ) {
            shouldRequireUnlockOnResume = true
        }
        super.onStop()
        try {
            CookieManager.getInstance().flush()
        } catch (_: Exception) {
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 1001) {
            if (fileUploadCallback == null) return
            var results: Array<Uri>? = null
            if (resultCode == RESULT_OK && data != null) {
                val dataString = data.dataString
                if (dataString != null) {
                    results = arrayOf(Uri.parse(dataString))
                } else if (data.clipData != null) {
                    val count = data.clipData!!.itemCount
                    results = Array(count) { i -> data.clipData!!.getItemAt(i).uri }
                }
            }
            fileUploadCallback?.onReceiveValue(results)
            fileUploadCallback = null
        }
    }

    companion object {
        const val EXTRA_WIDGET_ACTION = "igseek.widget_action"
        const val WIDGET_ACTION_NEW_CHAT = "new_chat"
        private const val BIOMETRIC_LOCK_KEY = "igseek:apk:biometricLock"
        private const val WIDGET_ACTION_KEY = "igseek:widget_action"
    }

    override fun onBackPressed() {
        if (!::webView.isInitialized) {
            super.onBackPressed()
            return
        }
        if (biometricLockOverlay != null) {
            promptBiometricUnlock()
            return
        }
        val popup = activePopupDialog
        val popupWv = activePopupWebView
        if (popup != null && popup.isShowing) {
            if (popupWv != null && popupWv.canGoBack()) {
                popupWv.goBack()
            } else {
                popup.dismiss()
            }
            return
        }
        // In-page settings have no WebView history entries. Let the active page
        // consume Back first, retaining normal navigation for all other screens.
        val current = webView.url
        if (current != null && isAppOrigin(Uri.parse(current))) {
            webView.evaluateJavascript(
                "window.dispatchEvent(new Event('igseek:settings-back',{cancelable:true}))"
            ) { unhandled ->
                if (unhandled != "false" && !isFinishing && !isDestroyed &&
                    webView.url == current && biometricLockOverlay == null && activePopupDialog?.isShowing != true) {
                    navigateBack()
                }
            }
            return
        }
        navigateBack()
    }

    private fun navigateBack() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
