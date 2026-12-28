package com.successsarthi.app.data.repository

import com.successsarthi.app.attendance.NfcSyncResponse
import com.successsarthi.app.attendance.NfcTapApiResponse
import com.successsarthi.app.attendance.NfcTapRequest
import com.successsarthi.app.attendance.ReaderMeResponse
import com.successsarthi.app.attendance.VirtualCardResponse
import com.successsarthi.app.data.model.AdminConsoleData
import com.successsarthi.app.data.model.AdmissionSubmitRequest
import com.successsarthi.app.data.model.AdmissionSubmitResult
import com.successsarthi.app.data.model.AllocatedStudentIdResult
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.HealthStatus
import com.successsarthi.app.data.model.PublicContentItem
import com.successsarthi.app.data.model.PublicOverviewResponse
import com.successsarthi.app.data.model.R2PresignDownloadResponse
import com.successsarthi.app.data.model.R2PresignUploadResponse
import com.successsarthi.app.data.model.SchoolSettings
import com.successsarthi.app.data.model.StudentChangePasswordResponse
import com.successsarthi.app.data.model.StudentLoginResponse
import com.successsarthi.app.data.model.StudentPortalData
import com.successsarthi.app.data.model.SubmitMarksRequest
import com.successsarthi.app.data.model.SubmitMarksResponse
import com.successsarthi.app.data.model.SyncProfileResult
import com.successsarthi.app.data.model.WebsiteConfig
import com.successsarthi.app.data.model.WebsitePublishResponse
import kotlinx.serialization.KSerializer

/**
 * Shared contract implemented by both UAT (Supabase via /api/uat/...) and
 * Production (AWS Amplify Gen 2 / AppSync via /api/aws/...).
 */
interface SchoolRepository {
    val providerLabel: String
    val isProductionScope: Boolean

    suspend fun checkHealth(): HealthStatus
    suspend fun loadPublicContent(): List<PublicContentItem>
    suspend fun loadPublicOverview(): PublicOverviewResponse
    suspend fun submitAdmission(request: AdmissionSubmitRequest): AdmissionSubmitResult

    // Student & Parent ID + password auth (Bearer token for native mobile)
    suspend fun studentLogin(loginId: String, password: String): StudentLoginResponse
    suspend fun studentLogout(token: String)
    suspend fun loadStudentPortal(token: String): StudentPortalData
    suspend fun changeStudentPassword(
        token: String,
        newPassword: String,
        currentPassword: String?,
    ): StudentChangePasswordResponse

    // Staff / Teacher / Executive / Owner auth & ERP
    suspend fun syncStaffProfile(
        idToken: String,
        displayName: String,
        isSignIn: Boolean,
    ): SyncProfileResult

    suspend fun loadErpSnapshot(idToken: String): ErpSnapshot

    suspend fun <T : Any> upsertRecords(
        idToken: String,
        collection: String,
        records: List<T>,
        serializer: KSerializer<T>,
    )

    suspend fun deleteRecord(idToken: String, collection: String, id: String)

    suspend fun saveSettings(idToken: String, settings: SchoolSettings)

    suspend fun allocateNextStudentId(
        idToken: String,
        currentSettings: SchoolSettings?,
        enrollmentType: String = "school",
    ): AllocatedStudentIdResult

    suspend fun appendAuditLog(
        idToken: String,
        actorName: String,
        action: String,
        entityType: String,
        entityId: String,
        reason: String,
    )

    suspend fun loadAdminConsole(idToken: String): AdminConsoleData

    suspend fun updateUserAccess(
        idToken: String,
        targetUserId: String,
        role: String?,
        approvalStatus: String?,
    )

    suspend fun resetStudentPassword(
        idToken: String,
        studentId: String,
        loginId: String,
    ): String

    suspend fun submitExamMarks(
        idToken: String,
        request: SubmitMarksRequest,
    ): SubmitMarksResponse

    // NFC Attendance APIs (PRD Section 9)
    suspend fun loadNfcReaderConfig(idToken: String): ReaderMeResponse

    suspend fun loadVirtualCard(bearerToken: String): VirtualCardResponse

    suspend fun submitNfcTap(
        idToken: String,
        request: NfcTapRequest,
    ): NfcTapApiResponse

    suspend fun syncOfflineNfcTaps(
        idToken: String,
        events: List<NfcTapRequest>,
    ): NfcSyncResponse

    // R2 Media Storage & Website Publish / Rollback APIs
    suspend fun presignUpload(
        token: String?,
        schoolId: String,
        folder: String,
        fileName: String,
        contentType: String,
        fileSize: Long,
        magicHeaderHex: String? = null,
        width: Int? = null,
        height: Int? = null,
    ): R2PresignUploadResponse

    suspend fun uploadBytesToPresignedUrl(
        uploadUrl: String,
        bytes: ByteArray,
        contentType: String,
    )

    suspend fun presignDownload(
        token: String,
        key: String,
    ): R2PresignDownloadResponse

    suspend fun deleteR2Object(
        token: String,
        key: String,
    )

    suspend fun publishWebsite(
        token: String,
        schoolId: String,
        config: WebsiteConfig,
        note: String? = null,
    ): WebsitePublishResponse

    suspend fun rollbackWebsite(
        token: String,
        schoolId: String,
        version: Int,
    ): WebsitePublishResponse
}
