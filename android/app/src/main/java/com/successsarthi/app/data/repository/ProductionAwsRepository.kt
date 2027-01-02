package com.successsarthi.app.data.repository

import com.successsarthi.app.attendance.NfcSyncResponse
import com.successsarthi.app.attendance.NfcTapApiResponse
import com.successsarthi.app.attendance.NfcTapRequest
import com.successsarthi.app.attendance.ReaderMeResponse
import com.successsarthi.app.attendance.VirtualCardResponse
import com.successsarthi.app.config.AppEnvironmentConfig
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
import com.successsarthi.app.data.model.SmsStatusDto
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
import com.successsarthi.app.data.model.StudentChangePasswordResponse
import com.successsarthi.app.data.model.StudentFeeOverviewResponse
import com.successsarthi.app.data.model.StudentLoginResponse
import com.successsarthi.app.data.model.StudentPortalData
import com.successsarthi.app.data.model.SubmitMarksRequest
import com.successsarthi.app.data.model.SubmitMarksResponse
import com.successsarthi.app.data.model.SyncProfileResult
import com.successsarthi.app.data.model.WebsiteConfig
import com.successsarthi.app.data.model.WebsitePublishResponse
import com.successsarthi.app.data.network.ApiClient
import com.successsarthi.app.data.network.ApiException
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.net.URLEncoder

@Serializable
private data class AwsPublicContentEnvelope(
    val items: List<PublicContentItem> = emptyList(),
    val configured: Boolean = false,
    val message: String? = null,
)

/**
 * Production repository scoped strictly to AWS Amplify Hosting + AWS AppSync / DynamoDB
 * via `/api/aws/...` endpoints.
 *
 * Isolation rule: NEVER falls back to `/api/uat/...` or Supabase.
 * Once `amplify/backend.ts` is deployed and AppSync resolvers are wired inside `src/app/api/aws/...`,
 * compile the APK with:
 *   gradle -p android assembleRelease -PAPP_ENV_LABEL=production -PAPP_URL=https://your-domain.amplifyapp.com
 */
class ProductionAwsRepository(
    private val envConfig: AppEnvironmentConfig,
    private val api: ApiClient,
) : SchoolRepository {

    override val providerLabel: String = "AWS Amplify Gen 2 / AppSync (${envConfig.awsRegion})"
    override val isProductionScope: Boolean = true

    private val schoolId: String get() = envConfig.schoolId
    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

    override suspend fun checkHealth(): HealthStatus {
        val raw = api.get("/api/health")
        return api.json.decodeFromString(HealthStatus.serializer(), raw)
    }

    override suspend fun loadPublicContent(): List<PublicContentItem> {
        val raw = api.get("/api/aws/public-content?schoolId=${enc(schoolId)}")
        return api.json.decodeFromString(AwsPublicContentEnvelope.serializer(), raw).items
    }

    override suspend fun loadPublicOverview(): PublicOverviewResponse {
        return PublicOverviewResponse(items = loadPublicContent())
    }

    override suspend fun submitAdmission(request: AdmissionSubmitRequest): AdmissionSubmitResult {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("applicantName", request.applicantName)
            put("targetClass", request.targetClass)
            put("guardianName", request.guardianName)
            put("phone", request.phone)
            put("email", request.email)
            put("notes", request.notes)
            if (!request.documentKey.isNullOrBlank()) put("documentKey", request.documentKey)
            if (!request.documentName.isNullOrBlank()) put("documentName", request.documentName)
        }.toString()
        val raw = api.post("/api/aws/admissions", payload)
        val obj = api.json.parseToJsonElement(raw) as JsonObject
        return AdmissionSubmitResult(
            id = obj["id"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            storedIn = providerLabel,
            message = obj["message"]?.jsonPrimitive?.contentOrNull,
        )
    }

    override suspend fun studentLogin(loginId: String, password: String): StudentLoginResponse {
        // Production AWS Cognito / AppSync student auth route placeholder
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("loginId", loginId.trim())
            put("password", password)
        }.toString()
        val raw = api.post("/api/auth/student/login", payload)
        return api.json.decodeFromString(StudentLoginResponse.serializer(), raw)
    }

    override suspend fun studentLogout(token: String) {
        try {
            api.post("/api/auth/student/logout", "{}", bearerToken = token)
        } catch (_: Exception) {
            // Ignore network failures during sign-out
        }
    }

    override suspend fun loadStudentPortal(token: String): StudentPortalData {
        val raw = api.get("/api/auth/student/me", bearerToken = token)
        return api.json.decodeFromString(StudentPortalData.serializer(), raw)
    }

    override suspend fun changeStudentPassword(
        token: String,
        newPassword: String,
        currentPassword: String?,
    ): StudentChangePasswordResponse {
        val payload = buildJsonObject {
            if (!currentPassword.isNullOrBlank()) put("currentPassword", currentPassword)
            put("newPassword", newPassword)
        }.toString()
        val raw = api.post("/api/auth/student/change-password", payload, bearerToken = token)
        return api.json.decodeFromString(StudentChangePasswordResponse.serializer(), raw)
    }

    override suspend fun syncStaffProfile(
        idToken: String,
        displayName: String,
        isSignIn: Boolean,
    ): SyncProfileResult {
        val payload = buildJsonObject {
            put("kind", "profile")
            put("schoolId", schoolId)
            put("user", buildJsonObject {
                put("displayName", displayName)
                put("isSignIn", isSignIn)
            })
        }.toString()
        api.post("/api/aws/auth-sync", payload, bearerToken = idToken)
        return SyncProfileResult(
            syncedTo = listOf("aws-amplify"),
            role = "visitor",
            approvalStatus = "pending_review",
        )
    }

    override suspend fun loadErpSnapshot(idToken: String): ErpSnapshot {
        val raw = api.get("/api/aws/erp?schoolId=${enc(schoolId)}", bearerToken = idToken)
        return api.json.decodeFromString(ErpSnapshot.serializer(), raw)
    }

    override suspend fun <T : Any> upsertRecords(
        idToken: String,
        collection: String,
        records: List<T>,
        serializer: KSerializer<T>,
    ) {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("collection", collection)
            put("records", api.json.encodeToJsonElement(ListSerializer(serializer), records))
        }.toString()
        api.put("/api/aws/erp", payload, bearerToken = idToken)
    }

    override suspend fun deleteRecord(idToken: String, collection: String, id: String) {
        api.delete(
            "/api/aws/erp?schoolId=${enc(schoolId)}&collection=${enc(collection)}&id=${enc(id)}",
            bearerToken = idToken,
        )
    }

    override suspend fun saveSettings(idToken: String, settings: SchoolSettings) {
        val payload = api.json.encodeToString(SchoolSettings.serializer(), settings)
        api.put("/api/aws/settings", payload, bearerToken = idToken)
    }

    override suspend fun allocateNextStudentId(
        idToken: String,
        currentSettings: SchoolSettings?,
        enrollmentType: String,
    ): AllocatedStudentIdResult {
        val payload = buildJsonObject {
            put("action", "allocateStudentId")
            put("schoolId", schoolId)
            put("enrollmentType", enrollmentType)
        }.toString()
        val raw = api.post("/api/aws/erp", payload, bearerToken = idToken)
        val obj = api.json.parseToJsonElement(raw) as JsonObject
        return AllocatedStudentIdResult(
            studentId = obj["studentId"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            nextSeq = obj["nextSeq"]?.jsonPrimitive?.intOrNull ?: 1,
            enrollmentType = obj["enrollmentType"]?.jsonPrimitive?.contentOrNull ?: enrollmentType,
        )
    }

    override suspend fun appendAuditLog(
        idToken: String,
        actorName: String,
        action: String,
        entityType: String,
        entityId: String,
        reason: String,
    ) {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("actorName", actorName)
            put("action", action)
            put("entityType", entityType)
            put("entityId", entityId)
            put("reason", reason)
        }.toString()
        api.post("/api/aws/audit-logs", payload, bearerToken = idToken)
    }

    override suspend fun loadAdminConsole(idToken: String): AdminConsoleData {
        throw ApiException(
            503,
            "AWS Amplify admin console endpoint is pending AppSync wiring in src/app/api/aws/."
        )
    }

    override suspend fun updateUserAccess(
        idToken: String,
        targetUserId: String,
        role: String?,
        approvalStatus: String?,
    ) {
        throw ApiException(
            503,
            "AWS Amplify user role assignment is pending Cognito/AppSync wiring."
        )
    }

    override suspend fun retryNotification(idToken: String, notificationId: String) {
        throw ApiException(503, "AWS Amplify notification retry endpoint is pending AppSync wiring.")
    }

    override suspend fun resetStudentPassword(
        idToken: String,
        studentId: String,
        loginId: String,
    ): String {
        throw ApiException(
            503,
            "AWS Amplify student credential reset is pending Cognito/AppSync wiring."
        )
    }

    override suspend fun submitExamMarks(
        idToken: String,
        request: SubmitMarksRequest,
    ): SubmitMarksResponse {
        throw ApiException(
            503,
            "AWS Amplify exam marks submission is pending AppSync wiring."
        )
    }

    override suspend fun loadNfcReaderConfig(idToken: String): ReaderMeResponse {
        throw ApiException(
            503,
            "AWS Amplify NFC reader config endpoint is pending AppSync wiring."
        )
    }

    override suspend fun loadVirtualCard(bearerToken: String): VirtualCardResponse {
        throw ApiException(
            503,
            "AWS Amplify virtual NFC card endpoint is pending Cognito/AppSync wiring."
        )
    }

    override suspend fun submitNfcTap(
        idToken: String,
        request: NfcTapRequest,
    ): NfcTapApiResponse {
        throw ApiException(
            503,
            "AWS Amplify NFC attendance tap processing is pending AppSync wiring."
        )
    }

    override suspend fun syncOfflineNfcTaps(
        idToken: String,
        events: List<NfcTapRequest>,
    ): NfcSyncResponse {
        throw ApiException(
            503,
            "AWS Amplify offline NFC attendance sync is pending AppSync wiring."
        )
    }

    override suspend fun presignUpload(
        token: String?,
        schoolId: String,
        folder: String,
        fileName: String,
        contentType: String,
        fileSize: Long,
        magicHeaderHex: String?,
        width: Int?,
        height: Int?,
        contentHash: String?,
    ): R2PresignUploadResponse {
        val payload = buildJsonObject {
            put("schoolId", schoolId.ifBlank { this@ProductionAwsRepository.schoolId })
            put("folder", folder)
            put("fileName", fileName)
            put("contentType", contentType)
            put("fileSize", fileSize)
            if (!magicHeaderHex.isNullOrBlank()) put("magicHeaderHex", magicHeaderHex)
            if (width != null && width > 0) put("width", width)
            if (height != null && height > 0) put("height", height)
            if (!contentHash.isNullOrBlank()) put("contentHash", contentHash)
        }.toString()
        val raw = api.post("/api/storage/r2/presign-upload", payload, bearerToken = token?.takeIf { it.isNotBlank() })
        return api.json.decodeFromString(R2PresignUploadResponse.serializer(), raw)
    }

    override suspend fun uploadBytesToPresignedUrl(
        uploadUrl: String,
        bytes: ByteArray,
        contentType: String,
    ) {
        api.putBytes(uploadUrl, bytes, contentType)
    }

    override suspend fun presignDownload(
        token: String,
        key: String,
    ): R2PresignDownloadResponse {
        val payload = buildJsonObject {
            put("key", key)
        }.toString()
        val raw = api.post("/api/storage/r2/presign-download", payload, bearerToken = token)
        return api.json.decodeFromString(R2PresignDownloadResponse.serializer(), raw)
    }

    override suspend fun deleteR2Object(
        token: String,
        key: String,
    ) {
        val payload = buildJsonObject {
            put("key", key)
        }.toString()
        api.post("/api/storage/r2/delete", payload, bearerToken = token)
    }

    override suspend fun publishWebsite(
        token: String,
        schoolId: String,
        config: WebsiteConfig,
        note: String?,
    ): WebsitePublishResponse {
        throw ApiException(
            503,
            "AWS Amplify website publishing is pending AppSync wiring."
        )
    }

    override suspend fun rollbackWebsite(
        token: String,
        schoolId: String,
        version: Int,
    ): WebsitePublishResponse {
        throw ApiException(
            503,
            "AWS Amplify website rollback is pending AppSync wiring."
        )
    }

    override suspend fun loadBillingSettings(token: String?): BillingSettingsDto {
        throw ApiException(503, "AWS Amplify fee billing settings endpoint is pending AppSync wiring.")
    }

    override suspend fun saveBillingSettings(idToken: String, settings: BillingSettingsDto): BillingSettingsDto {
        throw ApiException(503, "AWS Amplify fee billing settings update is pending AppSync wiring.")
    }

    override suspend fun loadPublicFeeOffers(className: String?): List<FeeOfferDto> = emptyList()

    override suspend fun loadFeeOffers(idToken: String): List<FeeOfferDto> {
        throw ApiException(503, "AWS Amplify fee offers endpoint is pending AppSync wiring.")
    }

    override suspend fun createFeeOffer(idToken: String, offer: FeeOfferDto): FeeOfferDto {
        throw ApiException(503, "AWS Amplify fee offer creation is pending AppSync wiring.")
    }

    override suspend fun updateFeeOffer(idToken: String, offer: FeeOfferDto): FeeOfferDto {
        throw ApiException(503, "AWS Amplify fee offer update is pending AppSync wiring.")
    }

    override suspend fun deleteFeeOffer(idToken: String, offerId: String) {
        throw ApiException(503, "AWS Amplify fee offer deletion is pending AppSync wiring.")
    }

    override suspend fun calculateFeeQuote(request: FeeQuoteRequest, bearerToken: String?): FeeQuoteDto {
        throw ApiException(503, "AWS Amplify fee quote endpoint is pending AppSync wiring.")
    }

    override suspend fun loadStudentFeeOverview(studentToken: String): StudentFeeOverviewResponse {
        throw ApiException(503, "AWS Amplify student fee overview endpoint is pending AppSync wiring.")
    }

    override suspend fun submitFeePayment(
        studentToken: String,
        request: FeePaymentSubmissionRequest,
    ): FeePaymentSubmissionDto {
        throw ApiException(503, "AWS Amplify fee payment submission is pending AppSync wiring.")
    }

    override suspend fun loadAdminStudentFeeOverview(
        idToken: String,
        studentId: String,
    ): AdminStudentFeeOverviewResponse {
        throw ApiException(503, "AWS Amplify admin student fee overview is pending AppSync wiring.")
    }

    override suspend fun enrollStudentFee(
        idToken: String,
        request: AdminEnrollFeeRequest,
    ) {
        throw ApiException(503, "AWS Amplify student fee enrollment is pending AppSync wiring.")
    }

    override suspend fun generateMonthlyBilling(
        idToken: String,
        request: GenerateMonthlyBillingRequest,
    ): GenerateMonthlyBillingResponse {
        throw ApiException(503, "AWS Amplify monthly billing run is pending AppSync wiring.")
    }

    override suspend fun loadFeeSubmissions(
        idToken: String,
        status: String?,
    ): List<FeePaymentSubmissionDto> {
        throw ApiException(503, "AWS Amplify fee verification queue is pending AppSync wiring.")
    }

    override suspend fun verifyFeeSubmission(
        idToken: String,
        submissionId: String,
        verifiedAmountPaise: Long,
        allocations: List<FeeAllocationInputDto>,
        allowUnallocatedOnly: Boolean,
    ): FeePaymentSubmissionDto {
        throw ApiException(503, "AWS Amplify fee payment verification is pending AppSync wiring.")
    }

    override suspend fun rejectFeeSubmission(
        idToken: String,
        submissionId: String,
        reason: String,
    ): FeePaymentSubmissionDto {
        throw ApiException(503, "AWS Amplify fee payment rejection is pending AppSync wiring.")
    }

    override suspend fun sendFeeReminder(
        idToken: String,
        request: SendFeeReminderRequest,
    ): FeeReminderResponse {
        throw ApiException(503, "AWS Amplify fee reminder dispatch is pending AppSync wiring.")
    }

    override suspend fun loadSmsStatus(idToken: String): SmsStatusDto {
        throw ApiException(503, "AWS Amplify SMS status endpoint is pending AppSync wiring.")
    }

    override suspend fun updateStudentFee(idToken: String, studentId: String, request: StudentFeeUpdateRequest) { throw ApiException(503, "AWS Amplify fee correction endpoint is pending AppSync wiring.") }
    override suspend fun applyAdvance(idToken: String, studentId: String, sourceSubmissionId: String, allocations: List<FeeAllocationInputDto>, reason: String) { throw ApiException(503, "AWS Amplify advance apply endpoint is pending AppSync wiring.") }
    override suspend fun reverseOrRefund(idToken: String, submissionId: String, kind: String, amountPaise: Long, allocations: List<FeeAllocationInputDto>, unallocatedPaise: Long, reason: String) { throw ApiException(503, "AWS Amplify refund/reversal endpoint is pending AppSync wiring.") }
    override suspend fun recordCounterPayment(idToken: String, studentId: String, amountPaise: Long, allocations: List<FeeAllocationInputDto>, paymentMode: String, idempotencyKey: String) { throw ApiException(503, "AWS Amplify counter payment endpoint is pending AppSync wiring.") }
    override suspend fun loadFeeReceipt(
        bearerToken: String,
        receiptId: String,
    ): FeeReceiptDto {
        throw ApiException(503, "AWS Amplify fee receipt endpoint is pending AppSync wiring.")
    }
}
