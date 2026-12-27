package com.igseek.app

import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.ProgressBar
import android.view.ContextThemeWrapper
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.Future

private const val INSTALL_RESULT = "com.igseek.mobile.NATIVE_UPDATE_RESULT"
private const val INSTALL_NONCE = "igseek.update.NONCE"

/** Explicit private broadcast destination, never a background UI launcher. */
class NativeUpdateResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != INSTALL_RESULT) return
        if (!NativeApkUpdater.deliverResult(intent) &&
            intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE) ==
                PackageInstaller.STATUS_PENDING_USER_ACTION) {
            val id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
            val installer = context.packageManager.packageInstaller
            try {
                if (installer.getSessionInfo(id)?.appPackageName == context.packageName)
                    installer.abandonSession(id)
            } catch (_: Exception) {}
        }
    }
}

/** All interaction is native and opt-in. The WebView cannot choose the APK,
 * request unknown-source permission or create an install session. */
internal class NativeApkUpdater(
    private val activity: Activity,
    private val canPresent: () -> Boolean,
    private val useDark: () -> Boolean,
) {
    private enum class Phase { IDLE, CHECKING, OFFER, DOWNLOADING, READY, SOURCE, PREPARING, INSTALLING, DOWNLOAD_FAILED, INSTALL_FAILED, SOURCE_DENIED }
    private val context = activity.applicationContext
    private val prefs = context.getSharedPreferences("igseek_native_updates_v1", Context.MODE_PRIVATE)
    private val io = Executors.newSingleThreadExecutor()
    private var phase = Phase.IDLE
    private var resumed = false
    private var destroyed = false
    private var generation = 0
    private var work: Future<*>? = null
    private var candidate: NativeUpdateManifest? = null
    private var downloaded: File? = null
    private var progressPercent = 0
    private var progressBar: ProgressBar? = null
    private var dialog: AlertDialog? = null
    private var sourcePaused = false
    private var sessionId: Int? = null
    private var sessionNonce: String? = null
    private var resultIntent: PendingIntent? = null
    private var pendingSystemUi: Intent? = null
    private var systemUiLaunched = false
    private var installerPaused = false
    private val main = Handler(Looper.getMainLooper())
    private var installTimeout: Runnable? = null

    companion object {
        // Route only to the exact controller that created this install session.
        // singleTop is not singleton; an older launcher Activity may resume
        // after another instance is destroyed.
        private val sessions = mutableMapOf<Int, NativeApkUpdater>()
        internal fun deliverResult(intent: Intent): Boolean =
            sessions[intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)]?.onInstallResult(intent) ?: false
        private const val CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000L
        private const val PREF_LAST_CHECK = "last_check_ms"
        private const val PREF_HIGHEST_CODE = "highest_verified_version"
    }

    fun onResume() {
        if (destroyed) return
        resumed = true
        if (phase == Phase.SOURCE && sourcePaused) {
            sourcePaused = false
            phase = if (installAllowed()) Phase.READY else Phase.SOURCE_DENIED
        }
        if (phase == Phase.INSTALLING && systemUiLaunched && installerPaused) {
            installerPaused = false
            scheduleResultProbe()
        }
        onVisible()
    }

    fun onVisible() {
        if (!visible()) return
        if (phase == Phase.IDLE) checkIfDue() else present()
    }

    fun onPause() {
        resumed = false
        if (phase == Phase.SOURCE) sourcePaused = true
        if (phase == Phase.INSTALLING && systemUiLaunched) {
            installerPaused = true
            cancelInstallTimeout()
        }
        hideDialog()
    }

    fun close() {
        destroyed = true
        resumed = false
        generation++
        work?.cancel(true)
        hideDialog()
        io.shutdownNow()
        // Once Android confirmation UI opens, Android owns the install.
        if (!systemUiLaunched) abandonSession()
        else {
            // Android may still install after confirmation. Detach this
            // destroyed Activity without cancelling the system's session.
            detachSessionOwner()
            cancelInstallTimeout()
        }
        downloaded?.delete()
        downloaded = null
    }

    private fun visible() = resumed && !destroyed && !activity.isFinishing &&
        !activity.isDestroyed && canPresent()

    private fun checkIfDue() {
        if (phase != Phase.IDLE) return
        val now = System.currentTimeMillis()
        val last = prefs.getLong(PREF_LAST_CHECK, 0)
        if (last > 0 && now >= last && now - last < CHECK_INTERVAL_MS) return
        // Missing/invalid/offline metadata is silent. Rate-limit checks and
        // declined offers independently of the WebView.
        prefs.edit().putLong(PREF_LAST_CHECK, now).apply()
        phase = Phase.CHECKING
        val token = ++generation
        work = io.submit {
            val found = try {
                NativeUpdateService.pruneOldDownloads(context)
                NativeUpdateService.check(context, prefs.getLong(PREF_HIGHEST_CODE, 0L))
            } catch (_: Exception) { null }
            activity.runOnUiThread {
                if (destroyed || token != generation) return@runOnUiThread
                val highest = prefs.getLong(PREF_HIGHEST_CODE, 0L)
                // Multiple launcher instances may finish checks out of order.
                // A stale callback cannot lower the already verified watermark.
                val fresh = found?.takeIf { it.versionCode >= highest }
                candidate = fresh
                phase = if (fresh == null) Phase.IDLE else Phase.OFFER
                if (fresh != null) {
                    prefs.edit().putLong(PREF_HIGHEST_CODE, maxOf(highest, fresh.versionCode)).apply()
                    present()
                }
            }
        }
    }

    private fun builder(): AlertDialog.Builder {
        val theme = if (useDark()) android.R.style.Theme_Material_Dialog_Alert
            else android.R.style.Theme_Material_Light_Dialog_Alert
        return AlertDialog.Builder(ContextThemeWrapper(activity, theme))
    }

    private fun hideDialog() {
        dialog?.dismiss()
        dialog = null
        progressBar = null
    }

    private fun showDialog(build: AlertDialog.Builder, onCancel: () -> Unit) {
        if (!visible() || dialog?.isShowing == true) return
        dialog = build.setOnCancelListener { onCancel() }.create().apply {
            setCanceledOnTouchOutside(false)
            show()
        }
    }

    private fun detail(manifest: NativeUpdateManifest): String {
        val details = activity.getString(R.string.native_update_details, manifest.versionName,
            manifest.sizeBytes / (1024.0 * 1024.0))
        return details + (manifest.releaseNotes?.takeIf { it.isNotBlank() }?.let { "\n\n$it" } ?: "")
    }

    private fun present() {
        if (!visible() || dialog?.isShowing == true) return
        val manifest = candidate ?: return
        when (phase) {
            Phase.OFFER -> showDialog(builder()
                .setTitle(R.string.native_update_available)
                .setMessage(detail(manifest))
                .setPositiveButton(R.string.native_update_download) { _, _ -> beginDownload() }
                .setNegativeButton(R.string.native_update_later) { _, _ -> defer() }, ::defer)
            Phase.DOWNLOADING, Phase.PREPARING -> {
                val bar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
                    isIndeterminate = phase == Phase.PREPARING
                    max = 100
                    progress = progressPercent
                }
                progressBar = bar
                val view = android.widget.FrameLayout(activity)
                val padding = (24 * activity.resources.displayMetrics.density).toInt()
                view.setPadding(padding, padding, padding, padding)
                view.addView(bar)
                showDialog(builder()
                    .setTitle(if (phase == Phase.DOWNLOADING) R.string.native_update_downloading else R.string.native_update_preparing)
                    .setView(view)
                    .setNegativeButton(android.R.string.cancel) { _, _ -> defer() }, ::defer)
            }
            Phase.READY -> showDialog(builder()
                .setTitle(R.string.native_update_ready)
                .setMessage(R.string.native_update_system_confirmation)
                .setPositiveButton(R.string.native_update_install) { _, _ -> requestInstall() }
                .setNegativeButton(R.string.native_update_later) { _, _ -> defer() }, ::defer)
            Phase.DOWNLOAD_FAILED -> showDialog(builder()
                .setTitle(R.string.native_update_failed)
                .setMessage(R.string.native_update_download_failed)
                .setPositiveButton(R.string.native_update_retry) { _, _ -> beginDownload() }
                .setNegativeButton(R.string.native_update_later) { _, _ -> defer() }, ::defer)
            Phase.INSTALL_FAILED -> showDialog(builder()
                .setTitle(R.string.native_update_failed)
                .setMessage(R.string.native_update_install_failed)
                .setPositiveButton(R.string.native_update_retry) { _, _ ->
                    if (downloaded?.isFile == true) requestInstall() else beginDownload()
                }
                .setNegativeButton(R.string.native_update_later) { _, _ -> defer() }, ::defer)
            Phase.SOURCE_DENIED -> showDialog(builder()
                .setTitle(R.string.native_update_permission_title)
                .setMessage(R.string.native_update_permission_denied)
                .setPositiveButton(R.string.native_update_open_settings) { _, _ -> openSourceSettings() }
                .setNegativeButton(R.string.native_update_later) { _, _ -> defer() }, ::defer)
            Phase.INSTALLING -> {
                // Pending installer consent arrived while backgrounded: do not
                // launch surprising UI on the next foreground; offer Continue.
                if (pendingSystemUi != null && !systemUiLaunched) showDialog(builder()
                    .setTitle(R.string.native_update_ready)
                    .setMessage(R.string.native_update_system_confirmation)
                    .setPositiveButton(R.string.native_update_continue) { _, _ -> launchSystemConsent() }
                    .setNegativeButton(R.string.native_update_later) { _, _ -> defer() }, ::defer)
            }
            else -> Unit
        }
    }

    private fun defer() {
        generation++
        work?.cancel(true)
        work = null
        hideDialog()
        if (!systemUiLaunched) abandonSession()
        downloaded?.delete()
        downloaded = null
        candidate = null
        phase = Phase.IDLE
    }

    private fun beginDownload() {
        val manifest = candidate ?: return
        if (!visible()) return
        if (manifest.versionCode < prefs.getLong(PREF_HIGHEST_CODE, 0L)) { defer(); return }
        hideDialog()
        downloaded?.delete()
        downloaded = null
        phase = Phase.DOWNLOADING
        progressPercent = 0
        present()
        val token = ++generation
        work = io.submit {
            var lastPercent = -1
            val file = try {
                NativeUpdateService.download(context, manifest) { bytes ->
                    val percent = (100L * bytes / manifest.sizeBytes).toInt()
                    if (percent != lastPercent) {
                        lastPercent = percent
                        activity.runOnUiThread {
                            if (!destroyed && token == generation) {
                                progressPercent = percent
                                progressBar?.progress = percent
                            }
                        }
                    }
                }
            } catch (_: Exception) { null }
            activity.runOnUiThread {
                if (destroyed || token != generation) {
                    file?.delete()
                } else {
                    downloaded = file
                    hideDialog()
                    phase = if (file != null) Phase.READY else Phase.DOWNLOAD_FAILED
                    present()
                }
            }
        }
    }

    private fun installAllowed(): Boolean =
        if (Build.VERSION.SDK_INT < 26) true
        else try { context.packageManager.canRequestPackageInstalls() } catch (_: Exception) { false }

    private fun requestInstall() {
        if (!visible()) return
        if ((candidate?.versionCode ?: 0L) < prefs.getLong(PREF_HIGHEST_CODE, 0L)) { defer(); return }
        hideDialog()
        if (!installAllowed()) {
            showDialog(builder()
                .setTitle(R.string.native_update_permission_title)
                .setMessage(R.string.native_update_permission_explanation)
                .setPositiveButton(R.string.native_update_open_settings) { _, _ -> openSourceSettings() }
                .setNegativeButton(R.string.native_update_later) { _, _ -> defer() }, ::defer)
            return
        }
        prepareInstall()
    }

    private fun openSourceSettings() {
        hideDialog()
        if (!visible()) return
        phase = Phase.SOURCE
        sourcePaused = false
        try {
            activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + context.packageName)))
        } catch (_: Exception) {
            phase = Phase.SOURCE_DENIED
            present()
        }
    }

    private fun prepareInstall() {
        val manifest = candidate ?: return
        val apk = downloaded ?: return
        phase = Phase.PREPARING
        present()
        val token = ++generation
        work = io.submit {
            val installer = context.packageManager.packageInstaller
            var prepared: Int? = null
            var invalidFile = false
            try {
                if (!NativeUpdateService.verifyArchive(context, manifest, apk)) {
                    invalidFile = true
                    error("APK metadata changed")
                }
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(manifest.packageName)
                params.setSize(manifest.sizeBytes)
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
                val id = installer.createSession(params)
                prepared = id
                installer.openSession(id).use { session ->
                    session.openWrite("base.apk", 0L, manifest.sizeBytes).use { output ->
                        val sha = try {
                            apk.inputStream().use { input ->
                                NativeUpdateService.copyBounded(input, output, manifest.sizeBytes, manifest.sizeBytes)
                            }
                        } catch (e: Exception) {
                            // A truncated or unreadable cache file is not a
                            // suitable retry candidate. Redownload on retry.
                            invalidFile = true
                            throw e
                        }
                        // Recheck exact bytes copied into the Android installer.
                        if (sha != manifest.sha256) {
                            invalidFile = true
                            error("APK digest changed")
                        }
                        session.fsync(output)
                    }
                }
                require(!Thread.currentThread().isInterrupted)
            } catch (_: Exception) {
                prepared?.let { try { installer.abandonSession(it) } catch (_: Exception) {} }
                prepared = null
            }
            val id = prepared
            if (invalidFile) apk.delete()
            activity.runOnUiThread {
                if (destroyed || token != generation || !visible()) {
                    id?.let { try { installer.abandonSession(it) } catch (_: Exception) {} }
                    if (!destroyed && token == generation) {
                        if (invalidFile) downloaded = null
                        phase = if (invalidFile) Phase.DOWNLOAD_FAILED else Phase.READY
                        hideDialog()
                        present()
                    }
                } else {
                    hideDialog()
                    if (manifest.versionCode < prefs.getLong(PREF_HIGHEST_CODE, 0L)) {
                        id?.let { try { installer.abandonSession(it) } catch (_: Exception) {} }
                        defer()
                    } else if (id == null) {
                        if (invalidFile) downloaded = null
                        phase = if (invalidFile) Phase.DOWNLOAD_FAILED else Phase.INSTALL_FAILED
                        present()
                    } else commitInstall(id)
                }
            }
        }
    }

    private fun commitInstall(id: Int) {
        sessionId = id
        sessionNonce = UUID.randomUUID().toString()
        sessions[id] = this
        systemUiLaunched = false
        installerPaused = false
        pendingSystemUi = null
        phase = Phase.INSTALLING
        try {
            val callback = Intent(context, NativeUpdateResultReceiver::class.java).apply {
                action = INSTALL_RESULT
                putExtra(INSTALL_NONCE, sessionNonce)
            }
            val flags = PendingIntent.FLAG_CANCEL_CURRENT or
                (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
            val receiver = PendingIntent.getBroadcast(context, id, callback, flags)
            resultIntent = receiver
            context.packageManager.packageInstaller.openSession(id).use { it.commit(receiver.intentSender) }
            scheduleConsentTimeout(id)
        } catch (_: Exception) {
            abandonSession()
            phase = Phase.INSTALL_FAILED
            present()
        }
    }

    @Suppress("DEPRECATION")
    private fun onInstallResult(intent: Intent): Boolean {
        if (destroyed || phase != Phase.INSTALLING || intent.getStringExtra(INSTALL_NONCE) != sessionNonce ||
            intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != sessionId) return false
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                if (systemUiLaunched) return true
                pendingSystemUi = if (Build.VERSION.SDK_INT >= 33)
                    intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                else intent.getParcelableExtra(Intent.EXTRA_INTENT)
                if (pendingSystemUi == null) {
                    abandonSession()
                    phase = Phase.INSTALL_FAILED
                    present()
                } else if (visible()) launchSystemConsent()
            }
            PackageInstaller.STATUS_SUCCESS -> {
                clearSession()
                downloaded?.delete()
                downloaded = null
                candidate = null
                phase = Phase.IDLE
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> {
                clearSession()
                defer()
            }
            else -> {
                val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
                clearSession()
                if (status == PackageInstaller.STATUS_FAILURE_INVALID ||
                    status == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE ||
                    status == PackageInstaller.STATUS_FAILURE_CONFLICT) {
                    downloaded?.delete()
                    downloaded = null
                }
                hideDialog()
                phase = Phase.INSTALL_FAILED
                present()
            }
        }
        return true
    }

    private fun launchSystemConsent() {
        if (!visible()) return
        val confirm = pendingSystemUi ?: return
        hideDialog()
        pendingSystemUi = null
        systemUiLaunched = true
        cancelInstallTimeout()
        try {
            activity.startActivity(confirm)
            // Some Android launch restrictions can suppress activity launch
            // without throwing/onPause. Probe even in that case; a real
            // confirmation pauses us and cancels this timer until return.
            if (resumed) scheduleResultProbe()
        } catch (_: Exception) {
            systemUiLaunched = false
            abandonSession()
            phase = Phase.INSTALL_FAILED
            present()
        }
    }

    private fun cancelInstallTimeout() {
        installTimeout?.let { main.removeCallbacks(it) }
        installTimeout = null
    }

    private fun scheduleConsentTimeout(id: Int) {
        cancelInstallTimeout()
        installTimeout = Runnable {
            if (!destroyed && phase == Phase.INSTALLING && sessionId == id && !systemUiLaunched) {
                // No consent UI opened, so there is no user-authorized
                // installation to interrupt. Recover from lost callbacks.
                hideDialog()
                abandonSession()
                phase = Phase.INSTALL_FAILED
                present()
            }
        }.also { main.postDelayed(it, 120_000L) }
    }

    private fun scheduleResultProbe(attempt: Int = 0) {
        cancelInstallTimeout()
        val id = sessionId ?: return
        installTimeout = Runnable {
            if (destroyed || !resumed || phase != Phase.INSTALLING || sessionId != id) return@Runnable
            val installer = context.packageManager.packageInstaller
            val sessionPresent = try { installer.getSessionInfo(id) != null } catch (_: Exception) { true }
            val installed = NativeUpdateService.identity(context)?.versionCode
            if (installed != null && installed >= (candidate?.versionCode ?: Long.MAX_VALUE)) {
                clearSession()
                defer()
            } else if (!sessionPresent) {
                // Android's session ended without its callback reaching us.
                // Keep the installed version, offer an independently verified retry.
                clearSession()
                phase = Phase.INSTALL_FAILED
                present()
            } else if (attempt < 3) {
                scheduleResultProbe(attempt + 1)
            } else {
                // The system is still responsible for a user-confirmed session.
                // Do not abandon it or start another; leave it to Android.
                detachSessionOwner()
                clearSession()
                defer()
            }
        }.also { main.postDelayed(it, 30_000L) }
    }

    private fun detachSessionOwner() {
        sessionId?.let { if (sessions[it] === this) sessions.remove(it) }
    }

    private fun clearSession() {
        cancelInstallTimeout()
        detachSessionOwner()
        resultIntent?.cancel()
        resultIntent = null
        sessionId = null
        sessionNonce = null
        pendingSystemUi = null
        systemUiLaunched = false
        installerPaused = false
    }

    private fun abandonSession() {
        sessionId?.let { try { context.packageManager.packageInstaller.abandonSession(it) } catch (_: Exception) {} }
        clearSession()
    }
}
