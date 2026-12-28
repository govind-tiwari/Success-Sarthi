package com.successsarthi.app.attendance

import com.successsarthi.app.data.model.AttendanceEvent
import com.successsarthi.app.data.model.CardReaderDevice
import kotlinx.serialization.Serializable

/**
 * All 9 attendance result outcomes required by PRD Section 11 Screen 5.
 */
enum class AttendanceOutcome(val label: String) {
    MARKED("Attendance Marked"),
    ALREADY_MARKED("Already Marked"),
    UNKNOWN_CARD("Unknown Card"),
    INVALID_CARD("Invalid Card"),
    READER_UNAUTHORIZED("Reader Unauthorized"),
    CARD_REVOKED("Card Revoked"),
    NETWORK_ERROR("Network Error"),
    UNSUPPORTED_CARD("Unsupported Card"),
    PENDING_SYNC("Pending Synchronization"),
}

@Serializable
data class AttendanceSessionOption(
    val id: String = "",
    val label: String = "",
    val dateKey: String = "",
    val kind: String = "gate",
)

@Serializable
data class ReaderMeResponse(
    val schoolId: String = "",
    val schoolName: String = "Success Sarthi",
    val cutoffTime: String = "08:30",
    val hceAid: String = "F0394148148100",
    val defaultReaderId: String = "",
    val readers: List<CardReaderDevice> = emptyList(),
    val sessions: List<AttendanceSessionOption> = emptyList(),
    val recentEvents: List<AttendanceEvent> = emptyList(),
)

@Serializable
data class VirtualCardResponse(
    val enabled: Boolean = false,
    val isDevTestCard: Boolean = false,
    val aid: String = "F0394148148100",
    val credentialType: String = "HCE_TOKEN",
    val credential: String = "",
    val cardStatus: String = "unassigned",
    val studentName: String = "",
    val className: String = "",
    val message: String? = null,
)

@Serializable
data class NfcTapRequest(
    val schoolId: String = "",
    val readerId: String,
    val credentialType: String,
    val credential: String,
    val technology: String,
    val sessionId: String,
    val clientEventId: String,
    val timestamp: String,
)

@Serializable
data class NfcTapStudentInfo(
    val id: String = "",
    val loginId: String = "",
    val name: String = "",
    val className: String = "",
    val personType: String = "student",
)

@Serializable
data class NfcTapAttendanceInfo(
    val id: String = "",
    val status: String = "",
    val eventType: String = "",
    val dateKey: String = "",
    val timestampMs: Long = 0L,
)

@Serializable
data class NfcTapApiResponse(
    val success: Boolean = false,
    val status: String = "",
    val message: String = "",
    val student: NfcTapStudentInfo? = null,
    val attendance: NfcTapAttendanceInfo? = null,
    val idempotentReplay: Boolean = false,
    val credentialType: String = "",
    val technology: String = "",
    val clientEventId: String? = null,
    val error: String? = null,
)

@Serializable
data class NfcSyncResponse(
    val ok: Boolean = false,
    val syncedCount: Int = 0,
    val results: List<NfcTapApiResponse> = emptyList(),
)

data class AttendanceProcessResult(
    val outcome: AttendanceOutcome,
    val title: String,
    val message: String,
    val studentId: String? = null,
    val studentName: String? = null,
    val studentLoginId: String? = null,
    val studentPhotoUrl: String? = null,
    val className: String? = null,
    val dateKey: String? = null,
    val attendanceStatus: String? = null,
    val technology: String = "",
    val credentialType: String = "",
    val credentialPreview: String = "",
    val clientEventId: String = "",
    val timestampMs: Long = System.currentTimeMillis(),
    val idempotentReplay: Boolean = false,
)
