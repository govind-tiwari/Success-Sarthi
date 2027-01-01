package com.successsarthi.app.notifications

import com.successsarthi.app.BuildConfig
import com.successsarthi.app.config.AppEnvironmentConfig
import com.successsarthi.app.data.network.ApiClient
import kotlinx.serialization.encodeToString
import java.net.URLEncoder

class NotificationRepository(
    private val envConfig: AppEnvironmentConfig,
    private val apiClient: ApiClient,
) {
    suspend fun registerFcmToken(
        bearerToken: String,
        fcmToken: String,
        deviceId: String?,
    ): Boolean {
        if (!envConfig.usesSharedApiRoutes || fcmToken.isBlank()) return false
        return try {
            val payload = apiClient.json.encodeToString(
                FcmTokenRegisterRequest(
                    schoolId = envConfig.schoolId,
                    token = fcmToken,
                    platform = "android",
                    deviceId = deviceId,
                    appVersion = BuildConfig.VERSION_NAME,
                )
            )
            apiClient.post("/api/notifications/fcm-token", payload, bearerToken)
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun unregisterFcmToken(
        bearerToken: String,
        fcmToken: String,
    ): Boolean {
        if (!envConfig.usesSharedApiRoutes || fcmToken.isBlank()) return false
        return try {
            val encSchool = URLEncoder.encode(envConfig.schoolId, "UTF-8")
            val encToken = URLEncoder.encode(fcmToken, "UTF-8")
            apiClient.delete("/api/notifications/fcm-token?schoolId=$encSchool&token=$encToken", bearerToken)
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun fetchNotifications(
        bearerToken: String,
        category: String = "all",
        unreadOnly: Boolean = false,
        limit: Int = 20,
        offset: Int = 0,
    ): NotificationsListResponse {
        if (!envConfig.usesSharedApiRoutes) return NotificationsListResponse()
        val encSchool = URLEncoder.encode(envConfig.schoolId, "UTF-8")
        val encCategory = URLEncoder.encode(category, "UTF-8")
        val path = "/api/notifications?schoolId=$encSchool&category=$encCategory&unreadOnly=$unreadOnly&limit=$limit&offset=$offset"
        val raw = apiClient.get(path, bearerToken)
        return apiClient.json.decodeFromString(NotificationsListResponse.serializer(), raw)
    }

    suspend fun markNotificationRead(
        bearerToken: String,
        notificationId: String,
    ): Boolean {
        if (!envConfig.usesSharedApiRoutes) return false
        return try {
            val payload = apiClient.json.encodeToString(
                MarkNotificationReadRequest(
                    schoolId = envConfig.schoolId,
                    notificationId = notificationId,
                )
            )
            apiClient.patch("/api/notifications", payload, bearerToken)
            true
        } catch (_: Exception) {
            false
        }
    }

    suspend fun markAllRead(bearerToken: String): Boolean {
        if (!envConfig.usesSharedApiRoutes) return false
        return try {
            val payload = apiClient.json.encodeToString(
                MarkNotificationReadRequest(
                    schoolId = envConfig.schoolId,
                    markAllRead = true,
                )
            )
            apiClient.patch("/api/notifications", payload, bearerToken)
            true
        } catch (_: Exception) {
            false
        }
    }
}
