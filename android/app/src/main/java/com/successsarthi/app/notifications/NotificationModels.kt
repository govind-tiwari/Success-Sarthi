package com.successsarthi.app.notifications

import kotlinx.serialization.Serializable

@Serializable
data class InAppNotificationItem(
    val id: String = "",
    val eventType: String = "",
    val category: String = "notices",
    val title: String = "",
    val body: String = "",
    val priority: String = "normal",
    val data: Map<String, String> = emptyMap(),
    val actionRoute: String = "overview",
    val actorName: String? = null,
    val isRead: Boolean = false,
    val readAt: String? = null,
    val createdAt: String = "",
)

@Serializable
data class NotificationsListResponse(
    val items: List<InAppNotificationItem> = emptyList(),
    val total: Int = 0,
    val unreadCount: Int = 0,
    val hasMore: Boolean = false,
    val warning: String? = null,
)

@Serializable
data class FcmTokenRegisterRequest(
    val schoolId: String,
    val token: String,
    val platform: String = "android",
    val deviceId: String? = null,
    val appVersion: String? = null,
)

@Serializable
data class FcmTokenDeleteRequest(
    val schoolId: String,
    val token: String,
)

@Serializable
data class MarkNotificationReadRequest(
    val schoolId: String,
    val notificationId: String? = null,
    val markAllRead: Boolean? = null,
)
