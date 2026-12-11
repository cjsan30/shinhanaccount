package io.github.cjsan30.shinhanhae.calculator

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/*
 * Keeps the payment-notice connection alive (error catalog E20). Android can show notification access as allowed
 * while it no longer hands notices to the app. The app asks Android to connect again: when the connection drops
 * while the app runs, after an app update, and when the app is opened. Only if that fails is the person told.
 */

private const val CONNECTION_LOG_TAG = "ShinhanhaeListenerLink"
private const val CONNECTION_CHANNEL = "listener_connection"
internal const val CONNECTION_NOTICE_ID = 2010
/** Time Android is given to connect again before the person is told. */
private const val RECONNECT_GRACE_MS = 10_000L

internal fun listenerComponent(context: Context) = ComponentName(context, ShinhanMessageNotificationListener::class.java)

internal fun notificationAccessGranted(context: Context) =
    NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

/** Asks Android to connect the listener again; harmless when it is already connected. */
internal fun requestListenerRebind(context: Context) {
    try {
        NotificationListenerService.requestRebind(listenerComponent(context))
    } catch (error: Exception) {
        Log.w(CONNECTION_LOG_TAG, "Rebind request failed", error)
    }
}

/** True when access is allowed but the listener is not connected: the case this file repairs. */
internal fun listenerNeedsReconnect(accessGranted: Boolean, connected: Boolean) = accessGranted && !connected

/** Called when Android disconnects the listener while the app runs. */
internal fun handleListenerDisconnected(context: Context) {
    if (!notificationAccessGranted(context)) return // turned off by the person: nothing to repair
    requestListenerRebind(context)
    Handler(Looper.getMainLooper()).postDelayed({
        if (listenerNeedsReconnect(notificationAccessGranted(context), ShinhanMessageNotificationListener.connected)) {
            postListenerDisconnectedNotice(context)
        }
    }, RECONNECT_GRACE_MS)
}

/** Decision 2026-12-10 (E20): the phone notice uses the same words as the home-screen notice; a tap opens the app. */
internal fun postListenerDisconnectedNotice(context: Context) {
    try {
        if (!canPostNotifications(context)) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManagerCompat.from(context).createNotificationChannel(NotificationChannel(CONNECTION_CHANNEL, "결제 알림 연결", NotificationManager.IMPORTANCE_HIGH))
        }
        val notification = NotificationCompat.Builder(context, CONNECTION_CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle("결제 알림 연결이 끊겼습니다.")
            .setContentText("다시 연결하시겠습니까?")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .also { builder -> openAppIntent(context, CONNECTION_NOTICE_ID)?.let(builder::setContentIntent) }
        NotificationManagerCompat.from(context).notify(CONNECTION_NOTICE_ID, notification.build())
    } catch (error: Exception) {
        Log.w(CONNECTION_LOG_TAG, "Connection notice could not be posted", error)
    }
}

internal fun cancelListenerDisconnectedNotice(context: Context) {
    try { NotificationManagerCompat.from(context).cancel(CONNECTION_NOTICE_ID) } catch (_: Exception) { }
}

/**
 * Opens the switch for this app alone where Android has that screen (Android 11+), otherwise the list of apps
 * with notification access. Returns true for the single-switch screen.
 */
internal fun openListenerSettings(context: Context): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        try {
            val detail = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listenerComponent(context).flattenToString())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(detail)
            return true
        } catch (error: Exception) {
            Log.w(CONNECTION_LOG_TAG, "Single-switch settings screen is missing", error)
        }
    }
    context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    return false
}

/** Some phones do not connect a listener again after its app is updated; ask once the update is in. */
class ListenerRebindReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED && notificationAccessGranted(context)) requestListenerRebind(context)
    }
}
