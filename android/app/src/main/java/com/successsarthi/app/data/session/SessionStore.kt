package com.successsarthi.app.data.session

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.successsarthi.app.attendance.NfcTapRequest
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json

private val Context.sarthiDataStore by preferencesDataStore(name = "sarthi_session_prefs")

data class StoredStudentSession(
    val token: String,
    val studentId: String,
    val loginId: String,
    val mustChangePassword: Boolean,
)

data class StoredStaffSession(
    val idToken: String,
    val refreshToken: String,
    val userId: String,
    val email: String,
    val displayName: String,
    val role: String,
    val approvalStatus: String,
)

class SessionStore(private val context: Context) {
    private object Keys {
        val STUDENT_TOKEN = stringPreferencesKey("student_token")
        val STUDENT_ID = stringPreferencesKey("student_id")
        val STUDENT_LOGIN_ID = stringPreferencesKey("student_login_id")
        val STUDENT_MUST_CHANGE_PW = booleanPreferencesKey("student_must_change_pw")

        val STAFF_ID_TOKEN = stringPreferencesKey("staff_id_token")
        val STAFF_REFRESH_TOKEN = stringPreferencesKey("staff_refresh_token")
        val STAFF_USER_ID = stringPreferencesKey("staff_user_id")
        val STAFF_EMAIL = stringPreferencesKey("staff_email")
        val STAFF_DISPLAY_NAME = stringPreferencesKey("staff_display_name")
        val STAFF_ROLE = stringPreferencesKey("staff_role")
        val STAFF_APPROVAL_STATUS = stringPreferencesKey("staff_approval_status")

        val PENDING_NFC_TAPS_JSON = stringPreferencesKey("pending_nfc_taps_json")
        val FCM_TOKEN = stringPreferencesKey("fcm_token")
        val DEVICE_INSTALL_ID = stringPreferencesKey("device_install_id")
    }

    private val queueJson = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    val studentSessionFlow: Flow<StoredStudentSession?> = context.sarthiDataStore.data.map { prefs ->
        val token = prefs[Keys.STUDENT_TOKEN].orEmpty()
        val loginId = prefs[Keys.STUDENT_LOGIN_ID].orEmpty()
        if (token.isBlank() || loginId.isBlank()) {
            null
        } else {
            StoredStudentSession(
                token = token,
                studentId = prefs[Keys.STUDENT_ID].orEmpty(),
                loginId = loginId,
                mustChangePassword = prefs[Keys.STUDENT_MUST_CHANGE_PW] ?: false,
            )
        }
    }

    val staffSessionFlow: Flow<StoredStaffSession?> = context.sarthiDataStore.data.map { prefs ->
        val idToken = prefs[Keys.STAFF_ID_TOKEN].orEmpty()
        val userId = prefs[Keys.STAFF_USER_ID].orEmpty()
        if (idToken.isBlank() || userId.isBlank()) {
            null
        } else {
            StoredStaffSession(
                idToken = idToken,
                refreshToken = prefs[Keys.STAFF_REFRESH_TOKEN].orEmpty(),
                userId = userId,
                email = prefs[Keys.STAFF_EMAIL].orEmpty(),
                displayName = prefs[Keys.STAFF_DISPLAY_NAME].orEmpty(),
                role = prefs[Keys.STAFF_ROLE].orEmpty().ifBlank { "visitor" },
                approvalStatus = prefs[Keys.STAFF_APPROVAL_STATUS].orEmpty().ifBlank { "pending_review" },
            )
        }
    }

    suspend fun getStudentSession(): StoredStudentSession? = studentSessionFlow.first()

    suspend fun getStaffSession(): StoredStaffSession? = staffSessionFlow.first()

    suspend fun saveStudentSession(session: StoredStudentSession) {
        context.sarthiDataStore.edit { prefs ->
            prefs[Keys.STUDENT_TOKEN] = session.token
            prefs[Keys.STUDENT_ID] = session.studentId
            prefs[Keys.STUDENT_LOGIN_ID] = session.loginId
            prefs[Keys.STUDENT_MUST_CHANGE_PW] = session.mustChangePassword
        }
    }

    suspend fun clearStudentSession() {
        context.sarthiDataStore.edit { prefs ->
            prefs.remove(Keys.STUDENT_TOKEN)
            prefs.remove(Keys.STUDENT_ID)
            prefs.remove(Keys.STUDENT_LOGIN_ID)
            prefs.remove(Keys.STUDENT_MUST_CHANGE_PW)
        }
    }

    suspend fun saveStaffSession(session: StoredStaffSession) {
        context.sarthiDataStore.edit { prefs ->
            prefs[Keys.STAFF_ID_TOKEN] = session.idToken
            prefs[Keys.STAFF_REFRESH_TOKEN] = session.refreshToken
            prefs[Keys.STAFF_USER_ID] = session.userId
            prefs[Keys.STAFF_EMAIL] = session.email
            prefs[Keys.STAFF_DISPLAY_NAME] = session.displayName
            prefs[Keys.STAFF_ROLE] = session.role
            prefs[Keys.STAFF_APPROVAL_STATUS] = session.approvalStatus
        }
    }

    suspend fun clearStaffSession() {
        context.sarthiDataStore.edit { prefs ->
            prefs.remove(Keys.STAFF_ID_TOKEN)
            prefs.remove(Keys.STAFF_REFRESH_TOKEN)
            prefs.remove(Keys.STAFF_USER_ID)
            prefs.remove(Keys.STAFF_EMAIL)
            prefs.remove(Keys.STAFF_DISPLAY_NAME)
            prefs.remove(Keys.STAFF_ROLE)
            prefs.remove(Keys.STAFF_APPROVAL_STATUS)
        }
    }

    suspend fun loadPendingNfcTaps(): List<NfcTapRequest> {
        val raw = context.sarthiDataStore.data.first()[Keys.PENDING_NFC_TAPS_JSON].orEmpty()
        if (raw.isBlank()) return emptyList()
        return try {
            queueJson.decodeFromString(ListSerializer(NfcTapRequest.serializer()), raw)
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun savePendingNfcTaps(items: List<NfcTapRequest>) {
        val encoded = queueJson.encodeToString(ListSerializer(NfcTapRequest.serializer()), items)
        context.sarthiDataStore.edit { prefs ->
            prefs[Keys.PENDING_NFC_TAPS_JSON] = encoded
        }
    }

    suspend fun saveFcmToken(token: String) {
        val trimmed = token.trim()
        if (trimmed.isBlank()) return
        context.sarthiDataStore.edit { prefs ->
            prefs[Keys.FCM_TOKEN] = trimmed
        }
    }

    suspend fun getFcmToken(): String = context.sarthiDataStore.data.first()[Keys.FCM_TOKEN].orEmpty()

    suspend fun getOrCreateDeviceInstallId(): String {
        val existing = context.sarthiDataStore.data.first()[Keys.DEVICE_INSTALL_ID].orEmpty()
        if (existing.isNotBlank()) return existing
        val generated = "and_${java.util.UUID.randomUUID().toString().replace("-", "").take(16)}"
        context.sarthiDataStore.edit { prefs ->
            prefs[Keys.DEVICE_INSTALL_ID] = generated
        }
        return generated
    }
}
