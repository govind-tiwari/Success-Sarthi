package com.successsarthi.app.notifications

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.successsarthi.app.SarthiApplication
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class SarthiFirebaseMessagingService : FirebaseMessagingService() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        val app = application as? SarthiApplication ?: return
        val container = app.container
        serviceScope.launch {
            container.sessionStore.saveFcmToken(token)
            val deviceId = container.sessionStore.getOrCreateDeviceInstallId()
            val bearer = container.sessionStore.getStaffSession()?.idToken?.takeIf { it.isNotBlank() }
                ?: container.sessionStore.getStudentSession()?.token?.takeIf { it.isNotBlank() }
                ?: return@launch
            container.notificationRepository.registerFcmToken(
                bearerToken = bearer,
                fcmToken = token,
                deviceId = deviceId,
            )
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        val title = message.notification?.title ?: data["title"].orEmpty().ifBlank { "Success Sarthi" }
        val body = message.notification?.body ?: data["body"].orEmpty()
        val channelId = data["channelId"].orEmpty().ifBlank { SarthiNotificationHelper.CHANNEL_NOTICES }
        val notificationId = data["notificationId"].orEmpty()
        val actionRoute = data["actionRoute"].orEmpty().ifBlank { "overview" }
        val eventType = data["eventType"].orEmpty()

        // Notify active UI so the bell unread badge & list refresh live
        NotificationEventBus.emitIncoming(notificationId)

        // Show system notification banner (tag deduplication prevents duplicate displays)
        if (title.isNotBlank() || body.isNotBlank()) {
            SarthiNotificationHelper.showNotification(
                context = applicationContext,
                title = title,
                body = body,
                channelId = channelId,
                notificationId = notificationId,
                actionRoute = actionRoute,
                eventType = eventType,
            )
        }
    }
}
