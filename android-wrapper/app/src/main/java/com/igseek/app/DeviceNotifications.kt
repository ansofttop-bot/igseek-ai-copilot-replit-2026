package com.igseek.app

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build

/** Local reminders belong to Android, so a suspended or discarded WebView cannot lose them. */
internal class DeviceNotifications(private val context: Context) {
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val prefs = context.getSharedPreferences("igseek_notifications", Context.MODE_PRIVATE)
    private val channel = "igseek_reminders"

    fun permission(): String {
        if (!manager.areNotificationsEnabled()) {
            return if (Build.VERSION.SDK_INT >= 33 && !prefs.getBoolean("asked", false)) "default" else "denied"
        }
        if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel(channel)?.importance == NotificationManager.IMPORTANCE_NONE) {
            return "denied"
        }
        return "granted"
    }

    fun markAsked() = prefs.edit().putBoolean("asked", true).apply()

    fun pause() {
        // Invalidate pending alarms even if notifications are enabled again before they fire.
        prefs.edit().putLong("generation", generation + 1).apply()
        manager.cancelAll()
    }

    private val generation get() = prefs.getLong("generation", 0)

    fun post(id: String, title: String, body: String, fireAt: Long): Boolean {
        if (permission() != "granted" || id.isBlank()) return false
        if (fireAt > System.currentTimeMillis()) {
            val intent = Intent(context, ReminderReceiver::class.java).apply {
                data = Uri.fromParts("igseek-reminder", id, null)
                putExtra("generation", generation)
                putExtra("title", title)
                putExtra("body", body)
            }
            val alarm = PendingIntent.getBroadcast(context, 0, intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            context.getSystemService(AlarmManager::class.java)
                .setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fireAt, alarm)
            return true
        }
        val open = PendingIntent.getActivity(context, 0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(channel, "IGseek", NotificationManager.IMPORTANCE_HIGH))
            Notification.Builder(context, channel)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL)
        }
        val notification = builder.setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title).setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setAutoCancel(true).setContentIntent(open).build()
        manager.notify(id, 1, notification)
        return true
    }

    fun receive(intent: Intent) {
        if (intent.getLongExtra("generation", -1) != generation) return
        val id = intent.data?.schemeSpecificPart ?: return
        post(id, intent.getStringExtra("title").orEmpty(), intent.getStringExtra("body").orEmpty(), 0)
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        DeviceNotifications(context).receive(intent)
    }
}
