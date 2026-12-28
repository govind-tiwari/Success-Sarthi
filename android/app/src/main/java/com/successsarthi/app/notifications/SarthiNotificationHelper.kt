package com.successsarthi.app.notifications

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.successsarthi.app.BuildConfig
import com.successsarthi.app.MainActivity
import com.successsarthi.app.R
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

object NotificationEventBus {
    private val _incomingEvents = MutableSharedFlow<String>(extraBufferCapacity = 16)
    val incomingEvents: SharedFlow<String> = _incomingEvents.asSharedFlow()

    fun emitIncoming(notificationId: String) {
        _incomingEvents.tryEmit(notificationId)
    }
}

object SarthiNotificationHelper {
    const val EXTRA_NOTIFICATION_ID = "sarthi_notification_id"
    const val EXTRA_ACTION_ROUTE = "sarthi_action_route"
    const val EXTRA_EVENT_TYPE = "sarthi_event_type"

    const val CHANNEL_ATTENDANCE = "sarthi_attendance"
    const val CHANNEL_ACADEMICS = "sarthi_academics"
    const val CHANNEL_NOTICES = "sarthi_notices"
    const val CHANNEL_BILLING = "sarthi_billing"
    const val CHANNEL_ADMIN = "sarthi_admin"

    private val channels = listOf(
        Triple(CHANNEL_ATTENDANCE, "Attendance & Campus Gate", "Tap-in, tap-out, late arrival, and card alerts"),
        Triple(CHANNEL_ACADEMICS, "Academics & Marks", "Exam marks, homework, timetables, and class updates"),
        Triple(CHANNEL_NOTICES, "School Notices & Events", "Direct notices, class circulars, and holidays"),
        Triple(CHANNEL_BILLING, "Fees & Payments", "Invoices, payment confirmations, and billing status"),
        Triple(CHANNEL_ADMIN, "Administration & Security", "Role assignments, admissions, and security alerts"),
    )

    fun createNotificationChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        channels.forEach { (id, name, description) ->
            val importance = if (id == CHANNEL_ATTENDANCE || id == CHANNEL_ADMIN || id == CHANNEL_BILLING) {
                NotificationManager.IMPORTANCE_HIGH
            } else {
                NotificationManager.IMPORTANCE_DEFAULT
            }
            val channel = NotificationChannel(id, name, importance).apply {
                this.description = description
                enableVibration(true)
            }
            manager.createNotificationChannel(channel)
        }
    }

    /**
     * Initializes FirebaseApp dynamically using BuildConfig values loaded from
     * firebase-applet-config.json (works even when google-services.json is absent).
     */
    fun ensureFirebaseInitialized(context: Context): Boolean {
        return try {
            if (FirebaseApp.getApps(context).isNotEmpty()) return true
            val apiKey = BuildConfig.FIREBASE_API_KEY
            val appId = BuildConfig.FIREBASE_APP_ID
            val projectId = BuildConfig.FIREBASE_PROJECT_ID
            if (apiKey.isBlank() || appId.isBlank() || projectId.isBlank()) {
                return false
            }
            val options = FirebaseOptions.Builder()
                .setApiKey(apiKey)
                .setApplicationId(appId)
                .setProjectId(projectId)
                .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID.takeIf { it.isNotBlank() })
                .setStorageBucket(BuildConfig.FIREBASE_STORAGE_BUCKET.takeIf { it.isNotBlank() })
                .build()
            FirebaseApp.initializeApp(context.applicationContext, options) != null
        } catch (_: Exception) {
            false
        }
    }

    suspend fun fetchCurrentFcmToken(context: Context): String? {
        if (!ensureFirebaseInitialized(context)) return null
        return suspendCancellableCoroutine { cont ->
            try {
                FirebaseMessaging.getInstance().token
                    .addOnCompleteListener { task ->
                        if (cont.isActive) {
                            cont.resume(if (task.isSuccessful) task.result else null)
                        }
                    }
            } catch (_: Exception) {
                if (cont.isActive) cont.resume(null)
            }
        }
    }

    fun hasNotificationPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun showNotification(
        context: Context,
        title: String,
        body: String,
        channelId: String = CHANNEL_NOTICES,
        notificationId: String = "",
        actionRoute: String = "overview",
        eventType: String = "",
    ) {
        if (!hasNotificationPermission(context)) return
        createNotificationChannels(context)

        val validChannel = channels.firstOrNull { it.first == channelId }?.first ?: CHANNEL_NOTICES
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(EXTRA_NOTIFICATION_ID, notificationId)
            putExtra(EXTRA_ACTION_ROUTE, actionRoute)
            putExtra(EXTRA_EVENT_TYPE, eventType)
        }

        val stableId = if (notificationId.isNotBlank()) notificationId.hashCode() else (title + body).hashCode()
        val pendingIntent = PendingIntent.getActivity(
            context,
            stableId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val priority = if (validChannel == CHANNEL_ATTENDANCE || validChannel == CHANNEL_ADMIN) {
            NotificationCompat.PRIORITY_HIGH
        } else {
            NotificationCompat.PRIORITY_DEFAULT
        }

        val notification = NotificationCompat.Builder(context, validChannel)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title.ifBlank { "Success Sarthi" })
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(priority)
            .setContentIntent(pendingIntent)
            .build()

        try {
            val tag = if (notificationId.isNotBlank()) notificationId else "sarthi_$stableId"
            NotificationManagerCompat.from(context).notify(tag, stableId, notification)
        } catch (_: SecurityException) {
            // Permission revoked at runtime
        }
    }
}
