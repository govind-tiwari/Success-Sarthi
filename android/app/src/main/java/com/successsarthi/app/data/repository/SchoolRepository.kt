package com.successsarthi.app.data.repository

import com.successsarthi.app.attendance.NfcSyncResponse
import com.successsarthi.app.attendance.NfcTapApiResponse
import com.successsarthi.app.attendance.NfcTapRequest
import com.successsarthi.app.attendance.ReaderMeResponse
import com.successsarthi.app.attendance.VirtualCardResponse
import com.successsarthi.app.data.model.AdminConsoleData
import com.successsarthi.app.data.model.AdminEnrollFeeRequest
import com.successsarthi.app.data.model.AdminStudentFeeOverviewResponse
import com.successsarthi.app.data.model.AdmissionSubmitRequest
import com.successsarthi.app.data.model.AdmissionSubmitResult
import com.successsarthi.app.data.model.AllocatedStudentIdResult
import com.successsarthi.app.data.model.BillingSettingsDto
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.FeeAllocationInputDto
import com.successsarthi.app.data.model.FeeOfferDto
import com.successsarthi.app.data.model.FeePaymentSubmissionDto
import com.successsarthi.app.data.model.FeePaymentSubmissionRequest
import com.successsarthi.app.data.model.FeeQuoteDto
import com.successsarthi.app.data.model.FeeQuoteRequest
import com.successsarthi.app.data.model.FeeReceiptDto
import com.successsarthi.app.data.model.FeeReminderResponse
import com.successsarthi.app.data.model.GenerateMonthlyBillingRequest
import com.successsarthi.app.data.model.GenerateMonthlyBillingResponse
import com.successsarthi.app.data.model.HealthStatus
import com.successsarthi.app.data.model.PublicContentItem
import com.successsarthi.app.data.model.PublicOverviewResponse
import com.successsarthi.app.data.model.R2PresignDownloadResponse
import com.successsarthi.app.data.model.R2PresignUploadResponse
import com.successsarthi.app.data.model.SchoolSettings
import com.successsarthi.app.data.model.SendFeeReminderRequest
import com.successsarthi.app.data.model.StudentFeeUpdateRequest
import com.successsarthi.app.data.model.SmsStatusDto
import com.successsarthi.app.data.model.StudentChangePasswordResponse
import com.successsarthi.app.data.model.StudentFeeOverviewResponse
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

    /**
     * Drops any conditional-fetch (ETag) snapshot cache and known record
     * revisions. Called on sign-out and after a revision conflict so the
     * next load is authoritative and never reuses another user's cache.
     */
    fun invalidateSnapshotCache() {}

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

    suspend fun retryNotification(idToken: String, notificationId: String)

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
        contentHash: String? = null,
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

    // Fee Management, QR Payments, Offers & Receipts APIs (integer paise)
    suspend fun loadBillingSettings(token: String? = null): BillingSettingsDto

    suspend fun saveBillingSettings(idToken: String, settings: BillingSettingsDto): BillingSettingsDto

    suspend fun loadPublicFeeOffers(className: String? = null): List<FeeOfferDto>

    suspend fun loadFeeOffers(idToken: String): List<FeeOfferDto>

    suspend fun createFeeOffer(idToken: String, offer: FeeOfferDto): FeeOfferDto

    suspend fun updateFeeOffer(idToken: String, offer: FeeOfferDto): FeeOfferDto

    suspend fun deleteFeeOffer(idToken: String, offerId: String)

    suspend fun calculateFeeQuote(request: FeeQuoteRequest, bearerToken: String? = null): FeeQuoteDto

    suspend fun loadStudentFeeOverview(studentToken: String): StudentFeeOverviewResponse

    suspend fun submitFeePayment(
        studentToken: String,
        request: FeePaymentSubmissionRequest,
    ): FeePaymentSubmissionDto

    suspend fun loadAdminStudentFeeOverview(
        idToken: String,
        studentId: String,
    ): AdminStudentFeeOverviewResponse

    suspend fun enrollStudentFee(
        idToken: String,
        request: AdminEnrollFeeRequest,
    )

    suspend fun generateMonthlyBilling(
        idToken: String,
        request: GenerateMonthlyBillingRequest,
    ): GenerateMonthlyBillingResponse

    suspend fun loadFeeSubmissions(
        idToken: String,
        status: String? = null,
    ): List<FeePaymentSubmissionDto>

    suspend fun verifyFeeSubmission(
        idToken: String,
        submissionId: String,
        verifiedAmountPaise: Long,
        allocations: List<FeeAllocationInputDto> = emptyList(),
        allowUnallocatedOnly: Boolean = false,
    ): FeePaymentSubmissionDto

    suspend fun updateStudentFee(idToken: String, studentId: String, request: StudentFeeUpdateRequest)
    suspend fun applyAdvance(idToken: String, studentId: String, sourceSubmissionId: String, allocations: List<FeeAllocationInputDto>, reason: String)
    suspend fun reverseOrRefund(idToken: String, submissionId: String, kind: String, amountPaise: Long, allocations: List<FeeAllocationInputDto>, unallocatedPaise: Long, reason: String)
    suspend fun recordCounterPayment(idToken: String, studentId: String, amountPaise: Long, allocations: List<FeeAllocationInputDto>, paymentMode: String, idempotencyKey: String)

    suspend fun rejectFeeSubmission(
        idToken: String,
        submissionId: String,
        reason: String,
    ): FeePaymentSubmissionDto

    suspend fun sendFeeReminder(
        idToken: String,
        request: SendFeeReminderRequest,
    ): FeeReminderResponse

    /** Staff-only SMS diagnosis: booleans + missing setting names, never values. */
    suspend fun loadSmsStatus(idToken: String): SmsStatusDto

    suspend fun loadFeeReceipt(
        bearerToken: String,
        receiptId: String,
    ): FeeReceiptDto
}
