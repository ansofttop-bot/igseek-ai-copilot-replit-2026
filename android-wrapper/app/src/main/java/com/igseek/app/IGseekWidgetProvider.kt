package com.igseek.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

/**
 * Home-screen widget for the IGseek WebView shell.
 *
 * The widget is a normal AppWidgetProvider: it is rendered by the launcher and
 * does not need the WebView to be alive. "Open" resumes the app, "New chat"
 * queues [MainActivity.WIDGET_ACTION_NEW_CHAT] in the shared prefs; the web
 * build picks it up through [MainActivity.NativeStorageBridge.getWidgetAction]
 * and presses the in-app New-chat control once the page has mounted.
 */
class IGseekWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            appWidgetManager.updateAppWidget(appWidgetId, buildViews(context))
        }
    }

    private fun launchIntent(context: Context, action: String?, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
            if (!action.isNullOrBlank()) {
                putExtra(MainActivity.EXTRA_WIDGET_ACTION, action)
            }
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun buildViews(context: Context): RemoteViews {
        val views = RemoteViews(context.packageName, R.layout.widget_igseek)
        views.setOnClickPendingIntent(R.id.widget_root, launchIntent(context, null, 1001))
        views.setOnClickPendingIntent(R.id.widget_open, launchIntent(context, null, 1002))
        views.setOnClickPendingIntent(
            R.id.widget_new_chat,
            launchIntent(context, MainActivity.WIDGET_ACTION_NEW_CHAT, 1003),
        )
        return views
    }
}
