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
import com.successsarthi.app.data.model.BillingSettingsEnvelope
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.FeeAllocationInputDto
import com.successsarthi.app.data.model.FeeOfferDto
import com.successsarthi.app.data.model.FeeOfferEnvelope
import com.successsarthi.app.data.model.FeeOffersEnvelope
import com.successsarthi.app.data.model.FeePaymentSubmissionDto
import com.successsarthi.app.data.model.FeePaymentSubmissionRequest
import com.successsarthi.app.data.model.FeeQuoteDto
import com.successsarthi.app.data.model.FeeQuoteEnvelope
import com.successsarthi.app.data.model.FeeQuoteRequest
import com.successsarthi.app.data.model.FeeReceiptDto
import com.successsarthi.app.data.model.FeeReceiptEnvelope
import com.successsarthi.app.data.model.FeeReminderResponse
import com.successsarthi.app.data.model.SmsStatusDto
import com.successsarthi.app.data.model.FeeSubmissionEnvelope
import com.successsarthi.app.data.model.FeeSubmissionsEnvelope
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
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.net.URLEncoder
import java.security.MessageDigest

@Serializable
private data class ContentListEnvelope(
    val items: List<PublicContentItem> = emptyList(),
)

@Serializable
private data class SyncEventResponse(
    val ok: Boolean = false,
    val syncedTo: List<String> = emptyList(),
    val profile: SyncProfilePayload? = null,
)

@Serializable
private data class SyncProfilePayload(
    val role: String = "visitor",
    val approvalStatus: String = "pending_review",
    val isProtectedAdmin: Boolean = false,
)

/**
 * Shared repository backed by the Next.js API routes (/api/uat/erp, fees, attendance, etc.).
 * - In UAT (supabase): connects to Vercel + Supabase PostgreSQL.
 * - In Production (postgres): connects to AWS Amplify Gen 3 + managed PostgreSQL, matching the web frontend.
 */
class UatApiRepository(
    private val envConfig: AppEnvironmentConfig,
    private val api: ApiClient,
) : SchoolRepository {

    override val providerLabel: String = if (envConfig.isProduction) {
        "AWS Amplify + PostgreSQL (Production)"
    } else {
        "Vercel + Supabase PostgreSQL (UAT)"
    }
    override val isProductionScope: Boolean = envConfig.isProduction

    private val schoolId: String get() = envConfig.schoolId

    // Conditional snapshot fetch (ETag/304). Cache is keyed by school +
    // a SHA-256 token fingerprint (never the raw token, and stronger than
    // the previous 32-bit hashCode) so a different signed-in user, or the
    // same user after a token/role change, never reuses a stale snapshot.
    // The server ETag covers role + row identity/updated_at + settings, so
    // an unchanged poll is a cheap 304 and any other user's save forces a
    // full authoritative snapshot on the next poll.
    private val snapshotMutex = Mutex()
    private var snapshotEtag: String? = null
    private var snapshotCacheKey: String? = null
    private var snapshotCache: ErpSnapshot? = null

    // Per-record server revisions (_revision = erp_records.updated_at)
    // captured from the last snapshot. Sent back as baseRevisions on
    // upsert so the server can compare-and-swap: if another admin saved
    // the same record first, the write is rejected with 409 instead of
    // silently overwriting their change with this device's stale copy.
    private val recordRevisions = mutableMapOf<String, String>()

    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

    private fun snapshotCacheKeyFor(idToken: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$schoolId:$idToken".toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    override fun invalidateSnapshotCache() {
        synchronized(recordRevisions) {
            snapshotEtag = null
            snapshotCacheKey = null
            snapshotCache = null
            recordRevisions.clear()
        }
    }

    private fun captureRecordRevisions(snapshotJson: String) {
        val collections = listOf(
            "content", "classes", "students", "staff", "admissions",
            "readers", "attendance", "inventory", "bills", "notices",
            "academics", "holidays", "audit_logs", "users",
        )
        runCatching {
            val root = api.json.parseToJsonElement(snapshotJson).jsonObject
            synchronized(recordRevisions) {
                recordRevisions.clear()
                for (collection in collections) {
                    val rows = root[collection]?.let { runCatching { it.jsonArray }.getOrNull() }
                        ?: continue
                    for (row in rows) {
                        val obj = runCatching { row.jsonObject }.getOrNull() ?: continue
                        val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: continue
                        val revision = obj["_revision"]?.jsonPrimitive?.contentOrNull ?: continue
                        if (id.isNotBlank() && revision.isNotBlank()) {
                            recordRevisions["$collection:$id"] = revision
                        }
                    }
                }
            }
        }
    }

    override suspend fun checkHealth(): HealthStatus {
        val raw = api.get("/api/health")
        return api.json.decodeFromString(HealthStatus.serializer(), raw)
    }

    override suspend fun loadPublicContent(): List<PublicContentItem> {
        val raw = api.get("/api/uat/erp?collection=content&schoolId=${enc(schoolId)}")
        return api.json.decodeFromString(ContentListEnvelope.serializer(), raw).items
    }

    override suspend fun loadPublicOverview(): PublicOverviewResponse {
        val raw = api.get("/api/uat/erp?collection=public_overview&schoolId=${enc(schoolId)}")
        return api.json.decodeFromString(PublicOverviewResponse.serializer(), raw)
    }

    override suspend fun submitAdmission(request: AdmissionSubmitRequest): AdmissionSubmitResult {
        val payload = buildJsonObject {
            put("action", "submitAdmission")
            put("schoolId", schoolId)
            put("enquiry", api.json.encodeToJsonElement(AdmissionSubmitRequest.serializer(), request))
        }.toString()
        val raw = api.post("/api/uat/erp", payload)
        val obj = api.json.parseToJsonElement(raw) as JsonObject
        return AdmissionSubmitResult(
            id = obj["id"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            storedIn = obj["storedIn"]?.jsonPrimitive?.contentOrNull ?: providerLabel,
        )
    }

    override suspend fun studentLogin(loginId: String, password: String): StudentLoginResponse {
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
            // Local session is still cleared even if offline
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
            if (!currentPassword.isNullOrBlank()) {
                put("currentPassword", currentPassword)
            }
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
            put(
                "user",
                buildJsonObject {
                    put("displayName", displayName)
                    put("isSignIn", isSignIn)
                },
            )
        }.toString()
        val raw = api.post("/api/sync/user-event", payload, bearerToken = idToken)
        val parsed = api.json.decodeFromString(SyncEventResponse.serializer(), raw)
        return SyncProfileResult(
            syncedTo = parsed.syncedTo,
            role = parsed.profile?.role ?: "visitor",
            approvalStatus = parsed.profile?.approvalStatus ?: "pending_review",
            isProtectedAdmin = parsed.profile?.isProtectedAdmin ?: false,
        )
    }

    override suspend fun loadErpSnapshot(idToken: String): ErpSnapshot =
        // Serialize conditional fetches: poll, resume, push and
        // refetch-after-save can race, and interleaved ETag/cache writes
        // could resurrect a stale snapshot over a newer one.
        snapshotMutex.withLock {
            val cacheKey = snapshotCacheKeyFor(idToken)
            val headers = synchronized(recordRevisions) {
                if (snapshotCacheKey == cacheKey && !snapshotEtag.isNullOrBlank()) {
                    mapOf("If-None-Match" to snapshotEtag!!)
                } else {
                    emptyMap()
                }
            }
            val raw = api.getRaw(
                "/api/uat/erp?schoolId=${enc(schoolId)}",
                bearerToken = idToken,
                extraHeaders = headers,
            )
            if (raw.statusCode == 304) {
                synchronized(recordRevisions) {
                    snapshotCache?.takeIf { snapshotCacheKey == cacheKey }?.let { return@withLock it }
                }
                // No usable cache (should not happen): refetch
                // unconditionally and cache that response properly.
                val retry = api.getRaw(
                    "/api/uat/erp?schoolId=${enc(schoolId)}",
                    bearerToken = idToken,
                )
                if (retry.statusCode !in 200..299) {
                    throw ApiException(
                        retry.statusCode,
                        "Snapshot load failed (HTTP ${retry.statusCode}). Check the app environment/server."
                    )
                }
                val snapshot = api.json.decodeFromString(ErpSnapshot.serializer(), retry.body)
                synchronized(recordRevisions) {
                    snapshotEtag = retry.header("ETag")
                    snapshotCacheKey = cacheKey
                    snapshotCache = snapshot
                }
                captureRecordRevisions(retry.body)
                return@withLock snapshot
            }
            if (raw.statusCode !in 200..299) {
                throw ApiException(
                    raw.statusCode,
                    "Snapshot load failed (HTTP ${raw.statusCode}). Check the app environment/server."
                )
            }
            val snapshot = api.json.decodeFromString(ErpSnapshot.serializer(), raw.body)
            synchronized(recordRevisions) {
                snapshotEtag = raw.header("ETag")
                snapshotCacheKey = cacheKey
                snapshotCache = snapshot
            }
            captureRecordRevisions(raw.body)
            snapshot
        }

    override suspend fun <T : Any> upsertRecords(
        idToken: String,
        collection: String,
        records: List<T>,
        serializer: KSerializer<T>,
    ) {
        val recordsElement = api.json.encodeToJsonElement(ListSerializer(serializer), records)
        val baseRevisions = synchronized(recordRevisions) {
            buildMap {
                for (element in recordsElement.jsonArray) {
                    val id = runCatching {
                        element.jsonObject["id"]?.jsonPrimitive?.contentOrNull
                    }.getOrNull() ?: continue
                    recordRevisions["$collection:$id"]?.let { put(id, it) }
                }
            }
        }
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("collection", collection)
            put("records", recordsElement)
            if (baseRevisions.isNotEmpty()) {
                put(
                    "baseRevisions",
                    buildJsonObject {
                        baseRevisions.forEach { (id, revision) -> put(id, revision) }
                    },
                )
            }
        }.toString()
        try {
            val response = api.put("/api/uat/erp", payload, bearerToken = idToken)
            // Record the new server revisions so a follow-up save of the
            // same record in this session does not false-conflict.
            runCatching {
                val revisions = api.json.parseToJsonElement(response)
                    .jsonObject["revisions"]?.jsonObject
                if (revisions != null) {
                    synchronized(recordRevisions) {
                        revisions.forEach { (id, revision) ->
                            revision.jsonPrimitive.contentOrNull?.let {
                                recordRevisions["$collection:$id"] = it
                            }
                        }
                    }
                }
            }
        } catch (e: ApiException) {
            if (e.statusCode == 409) {
                // Another admin saved first. Drop the conditional cache so
                // the immediate refetch is authoritative, and surface the
                // conflict instead of retrying over their change.
                synchronized(recordRevisions) {
                    snapshotEtag = null
                    snapshotCache = null
                    snapshotCacheKey = null
                }
            }
            throw e
        }
    }

    override suspend fun deleteRecord(idToken: String, collection: String, id: String) {
        api.delete(
            "/api/uat/erp?schoolId=${enc(schoolId)}&collection=${enc(collection)}&id=${enc(id)}",
            bearerToken = idToken,
        )
        synchronized(recordRevisions) {
            recordRevisions.remove("$collection:$id")
        }
    }

    override suspend fun saveSettings(idToken: String, settings: SchoolSettings) {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("collection", "settings")
            put("settings", api.json.encodeToJsonElement(SchoolSettings.serializer(), settings))
        }.toString()
        api.put("/api/uat/erp", payload, bearerToken = idToken)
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
            if (currentSettings != null) {
                put(
                    "currentSettings",
                    api.json.encodeToJsonElement(SchoolSettings.serializer(), currentSettings),
                )
            }
        }.toString()
        val raw = api.post("/api/uat/erp", payload, bearerToken = idToken)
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
            put("action", "appendAudit")
            put("schoolId", schoolId)
            put(
                "audit",
                buildJsonObject {
                    put("actorName", actorName)
                    put("action", action)
                    put("entityType", entityType)
                    put("entityId", entityId)
                    put("reason", reason)
                },
            )
        }.toString()
        api.post("/api/uat/erp", payload, bearerToken = idToken)
    }

    override suspend fun loadAdminConsole(idToken: String): AdminConsoleData {
        val raw = api.get("/api/admin/users?schoolId=${enc(schoolId)}", bearerToken = idToken)
        return api.json.decodeFromString(AdminConsoleData.serializer(), raw)
    }

    override suspend fun updateUserAccess(
        idToken: String,
        targetUserId: String,
        role: String?,
        approvalStatus: String?,
    ) {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("targetUserId", targetUserId)
            if (role != null) put("role", role)
            if (approvalStatus != null) put("approvalStatus", approvalStatus)
        }.toString()
        api.patch("/api/admin/users", payload, bearerToken = idToken)
    }

    override suspend fun retryNotification(idToken: String, notificationId: String) {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("notificationId", notificationId)
        }.toString()
        api.post("/api/admin/notifications/retry", payload, bearerToken = idToken)
    }

    override suspend fun resetStudentPassword(
        idToken: String,
        studentId: String,
        loginId: String,
    ): String {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("studentId", studentId)
            put("loginId", loginId)
        }.toString()
        val raw = api.post("/api/admin/students/reset-password", payload, bearerToken = idToken)
        val obj = api.json.parseToJsonElement(raw) as JsonObject
        return obj["defaultPassword"]?.jsonPrimitive?.contentOrNull ?: "password"
    }

    override suspend fun submitExamMarks(
        idToken: String,
        request: SubmitMarksRequest,
    ): SubmitMarksResponse {
        val payload = api.json.encodeToString(
            SubmitMarksRequest.serializer(),
            request.copy(schoolId = schoolId),
        )
        val rawResp = api.postRaw("/api/erp/marks/submit", payload, bearerToken = idToken)
        if (rawResp.statusCode == 401) {
            throw ApiException(401, "Session expired. Please sign in again.")
        }
        return try {
            api.json.decodeFromString(SubmitMarksResponse.serializer(), rawResp.body)
        } catch (_: Exception) {
            throw ApiException(rawResp.statusCode, "Marks submission failed (HTTP ${rawResp.statusCode}).")
        }
    }

    override suspend fun loadNfcReaderConfig(idToken: String): ReaderMeResponse {
        val raw = api.get("/api/attendance/nfc/readers/me?schoolId=${enc(schoolId)}", bearerToken = idToken)
        return api.json.decodeFromString(ReaderMeResponse.serializer(), raw)
    }

    override suspend fun loadVirtualCard(bearerToken: String): VirtualCardResponse {
        val raw = api.get("/api/attendance/nfc/card?schoolId=${enc(schoolId)}", bearerToken = bearerToken)
        return api.json.decodeFromString(VirtualCardResponse.serializer(), raw)
    }

    override suspend fun submitNfcTap(
        idToken: String,
        request: NfcTapRequest,
    ): NfcTapApiResponse {
        val payload = api.json.encodeToString(
            NfcTapRequest.serializer(),
            request.copy(schoolId = schoolId),
        )
        val rawResp = api.postRaw("/api/attendance/nfc/tap", payload, bearerToken = idToken)
        if (rawResp.statusCode == 401) {
            throw ApiException(401, "Session expired. Please sign in again.")
        }
        return try {
            api.json.decodeFromString(NfcTapApiResponse.serializer(), rawResp.body)
        } catch (_: Exception) {
            throw ApiException(rawResp.statusCode, "Attendance server error (HTTP ${rawResp.statusCode}).")
        }
    }

    override suspend fun syncOfflineNfcTaps(
        idToken: String,
        events: List<NfcTapRequest>,
    ): NfcSyncResponse {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("events", api.json.encodeToJsonElement(ListSerializer(NfcTapRequest.serializer()), events))
        }.toString()
        val raw = api.post("/api/attendance/nfc/sync", payload, bearerToken = idToken)
        return api.json.decodeFromString(NfcSyncResponse.serializer(), raw)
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
            put("schoolId", schoolId.ifBlank { this@UatApiRepository.schoolId })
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
        val payload = buildJsonObject {
            put("action", "publishWebsite")
            put("schoolId", schoolId.ifBlank { this@UatApiRepository.schoolId })
            put("config", api.json.encodeToJsonElement(WebsiteConfig.serializer(), config))
            if (!note.isNullOrBlank()) put("note", note.trim())
        }.toString()
        val raw = api.post("/api/uat/erp", payload, bearerToken = token)
        return api.json.decodeFromString(WebsitePublishResponse.serializer(), raw)
    }

    override suspend fun rollbackWebsite(
        token: String,
        schoolId: String,
        version: Int,
    ): WebsitePublishResponse {
        val payload = buildJsonObject {
            put("action", "rollbackWebsite")
            put("schoolId", schoolId.ifBlank { this@UatApiRepository.schoolId })
            put("version", version)
        }.toString()
        val raw = api.post("/api/uat/erp", payload, bearerToken = token)
        return api.json.decodeFromString(WebsitePublishResponse.serializer(), raw)
    }

    override suspend fun loadBillingSettings(token: String?): BillingSettingsDto {
        val raw = api.get("/api/fees/settings?schoolId=${enc(schoolId)}", bearerToken = token?.takeIf { it.isNotBlank() })
        return api.json.decodeFromString(BillingSettingsEnvelope.serializer(), raw).settings
    }

    override suspend fun saveBillingSettings(idToken: String, settings: BillingSettingsDto): BillingSettingsDto {
        val payload = api.json.encodeToString(
            BillingSettingsDto.serializer(),
            settings.copy(schoolId = settings.schoolId.ifBlank { schoolId }),
        )
        val raw = api.put("/api/fees/settings", payload, bearerToken = idToken)
        return api.json.decodeFromString(BillingSettingsEnvelope.serializer(), raw).settings
    }

    override suspend fun loadPublicFeeOffers(className: String?): List<FeeOfferDto> {
        val clsQuery = if (!className.isNullOrBlank()) "&className=${enc(className.trim())}" else ""
        val raw = api.get("/api/fees/offers/public?schoolId=${enc(schoolId)}$clsQuery")
        return api.json.decodeFromString(FeeOffersEnvelope.serializer(), raw).offers
    }

    override suspend fun loadFeeOffers(idToken: String): List<FeeOfferDto> {
        val raw = api.get("/api/fees/offers?schoolId=${enc(schoolId)}", bearerToken = idToken)
        return api.json.decodeFromString(FeeOffersEnvelope.serializer(), raw).offers
    }

    override suspend fun createFeeOffer(idToken: String, offer: FeeOfferDto): FeeOfferDto {
        val payload = api.json.encodeToString(
            FeeOfferDto.serializer(),
            offer.copy(schoolId = offer.schoolId.ifBlank { schoolId }),
        )
        val raw = api.post("/api/fees/offers", payload, bearerToken = idToken)
        return runCatching {
            api.json.decodeFromString(FeeOfferEnvelope.serializer(), raw).offer
        }.getOrElse {
            api.json.decodeFromString(FeeOfferDto.serializer(), raw)
        }
    }

    override suspend fun updateFeeOffer(idToken: String, offer: FeeOfferDto): FeeOfferDto {
        val payload = api.json.encodeToString(
            FeeOfferDto.serializer(),
            offer.copy(schoolId = offer.schoolId.ifBlank { schoolId }),
        )
        val raw = api.patch("/api/fees/offers", payload, bearerToken = idToken)
        return runCatching {
            api.json.decodeFromString(FeeOfferEnvelope.serializer(), raw).offer
        }.getOrElse {
            api.json.decodeFromString(FeeOfferDto.serializer(), raw)
        }
    }

    override suspend fun deleteFeeOffer(idToken: String, offerId: String) {
        api.delete(
            "/api/fees/offers?id=${enc(offerId)}&schoolId=${enc(schoolId)}",
            bearerToken = idToken,
        )
    }

    override suspend fun calculateFeeQuote(request: FeeQuoteRequest, bearerToken: String?): FeeQuoteDto {
        val payload = api.json.encodeToString(
            FeeQuoteRequest.serializer(),
            request.copy(schoolId = request.schoolId.ifBlank { schoolId }),
        )
        val raw = api.post("/api/fees/quote", payload, bearerToken = bearerToken?.takeIf { it.isNotBlank() })
        return api.json.decodeFromString(FeeQuoteEnvelope.serializer(), raw).quote
    }

    override suspend fun loadStudentFeeOverview(studentToken: String): StudentFeeOverviewResponse {
        val raw = api.get("/api/fees/student/overview?schoolId=${enc(schoolId)}", bearerToken = studentToken)
        return api.json.decodeFromString(StudentFeeOverviewResponse.serializer(), raw)
    }

    override suspend fun submitFeePayment(
        studentToken: String,
        request: FeePaymentSubmissionRequest,
    ): FeePaymentSubmissionDto {
        val payload = api.json.encodeToString(
            FeePaymentSubmissionRequest.serializer(),
            request.copy(schoolId = request.schoolId.ifBlank { schoolId }),
        )
        val raw = api.post("/api/fees/submissions", payload, bearerToken = studentToken)
        return runCatching {
            api.json.decodeFromString(FeeSubmissionEnvelope.serializer(), raw).submission
        }.getOrElse {
            api.json.decodeFromString(FeePaymentSubmissionDto.serializer(), raw)
        }
    }

    override suspend fun loadAdminStudentFeeOverview(
        idToken: String,
        studentId: String,
    ): AdminStudentFeeOverviewResponse {
        val raw = api.get(
            "/api/fees/admin/students/${enc(studentId)}?schoolId=${enc(schoolId)}",
            bearerToken = idToken,
        )
        return api.json.decodeFromString(AdminStudentFeeOverviewResponse.serializer(), raw)
    }

    override suspend fun enrollStudentFee(
        idToken: String,
        request: AdminEnrollFeeRequest,
    ) {
        val payload = api.json.encodeToString(
            AdminEnrollFeeRequest.serializer(),
            request.copy(schoolId = request.schoolId.ifBlank { schoolId }),
        )
        api.post("/api/fees/admin/enroll", payload, bearerToken = idToken)
    }

    override suspend fun generateMonthlyBilling(
        idToken: String,
        request: GenerateMonthlyBillingRequest,
    ): GenerateMonthlyBillingResponse {
        val payload = api.json.encodeToString(
            GenerateMonthlyBillingRequest.serializer(),
            request.copy(schoolId = request.schoolId.ifBlank { schoolId }),
        )
        val raw = api.post("/api/fees/admin/generate-monthly", payload, bearerToken = idToken)
        return api.json.decodeFromString(GenerateMonthlyBillingResponse.serializer(), raw)
    }

    override suspend fun loadFeeSubmissions(
        idToken: String,
        status: String?,
    ): List<FeePaymentSubmissionDto> {
        val statusQuery = if (!status.isNullOrBlank() && status != "all") "&status=${enc(status)}" else ""
        val raw = api.get(
            "/api/fees/admin/submissions?schoolId=${enc(schoolId)}$statusQuery",
            bearerToken = idToken,
        )
        return api.json.decodeFromString(FeeSubmissionsEnvelope.serializer(), raw).submissions
    }

    override suspend fun verifyFeeSubmission(
        idToken: String,
        submissionId: String,
        verifiedAmountPaise: Long,
        allocations: List<FeeAllocationInputDto>,
        allowUnallocatedOnly: Boolean,
    ): FeePaymentSubmissionDto {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("verifiedAmountPaise", verifiedAmountPaise)
            put("allocations", api.json.encodeToJsonElement(ListSerializer(FeeAllocationInputDto.serializer()), allocations))
            put("allowUnallocatedOnly", allowUnallocatedOnly)
            put("idempotencyKey", "verify-$submissionId")
        }.toString()
        val raw = api.post(
            "/api/fees/admin/submissions/${enc(submissionId)}/verify",
            payload,
            bearerToken = idToken,
        )
        runCatching {
            return api.json.decodeFromString(FeeSubmissionEnvelope.serializer(), raw).submission
        }
        val obj = api.json.parseToJsonElement(raw) as? JsonObject
        if (obj != null && (obj.containsKey("submissionId") || obj.containsKey("status"))) {
            return FeePaymentSubmissionDto(
                id = obj["submissionId"]?.jsonPrimitive?.contentOrNull
                    ?: obj["id"]?.jsonPrimitive?.contentOrNull
                    ?: submissionId,
                schoolId = schoolId,
                studentId = obj["studentId"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                status = obj["status"]?.jsonPrimitive?.contentOrNull ?: "verified",
                verifiedAmountPaise = obj["verifiedAmountPaise"]?.jsonPrimitive?.longOrNull ?: verifiedAmountPaise,
                receiptId = obj["receiptId"]?.jsonPrimitive?.contentOrNull,
                receiptNumber = obj["receiptNumber"]?.jsonPrimitive?.contentOrNull,
            )
        }
        return api.json.decodeFromString(FeePaymentSubmissionDto.serializer(), raw)
    }

    override suspend fun rejectFeeSubmission(
        idToken: String,
        submissionId: String,
        reason: String,
    ): FeePaymentSubmissionDto {
        val payload = buildJsonObject {
            put("schoolId", schoolId)
            put("reason", reason.trim())
        }.toString()
        val raw = api.post(
            "/api/fees/admin/submissions/${enc(submissionId)}/reject",
            payload,
            bearerToken = idToken,
        )
        runCatching {
            return api.json.decodeFromString(FeeSubmissionEnvelope.serializer(), raw).submission
        }
        val obj = api.json.parseToJsonElement(raw) as? JsonObject
        if (obj != null && (obj.containsKey("submissionId") || obj.containsKey("status"))) {
            return FeePaymentSubmissionDto(
                id = obj["submissionId"]?.jsonPrimitive?.contentOrNull
                    ?: obj["id"]?.jsonPrimitive?.contentOrNull
                    ?: submissionId,
                schoolId = schoolId,
                studentId = obj["studentId"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                status = obj["status"]?.jsonPrimitive?.contentOrNull ?: "rejected",
                rejectionReason = obj["reason"]?.jsonPrimitive?.contentOrNull
                    ?: obj["rejectionReason"]?.jsonPrimitive?.contentOrNull
                    ?: reason.trim(),
            )
        }
        return api.json.decodeFromString(FeePaymentSubmissionDto.serializer(), raw)
    }

    override suspend fun sendFeeReminder(
        idToken: String,
        request: SendFeeReminderRequest,
    ): FeeReminderResponse {
        val payload = api.json.encodeToString(
            SendFeeReminderRequest.serializer(),
            request.copy(schoolId = request.schoolId.ifBlank { schoolId }),
        )
        val raw = api.post("/api/fees/admin/remind", payload, bearerToken = idToken)
        return runCatching {
            api.json.decodeFromString(FeeReminderResponse.serializer(), raw)
        }.getOrElse {
            FeeReminderResponse(ok = true, studentId = request.studentId, periods = request.billingPeriods)
        }
    }

    override suspend fun loadSmsStatus(idToken: String): SmsStatusDto {
        val raw = api.get(
            "/api/sms/status?schoolId=${enc(schoolId)}",
            bearerToken = idToken,
        )
        return api.json.decodeFromString(SmsStatusDto.serializer(), raw)
    }

    override suspend fun updateStudentFee(idToken: String, studentId: String, request: StudentFeeUpdateRequest) {
        val payload = api.json.encodeToString(StudentFeeUpdateRequest.serializer(), request.copy(schoolId = request.schoolId.ifBlank { schoolId }))
        api.patch("/api/fees/admin/students/${enc(studentId)}", payload, bearerToken = idToken)
    }
    override suspend fun applyAdvance(idToken: String, studentId: String, sourceSubmissionId: String, allocations: List<FeeAllocationInputDto>, reason: String) {
        val payload = buildJsonObject {
            put("schoolId", schoolId); put("studentId", studentId); put("sourceSubmissionId", sourceSubmissionId)
            put("allocations", api.json.encodeToJsonElement(ListSerializer(FeeAllocationInputDto.serializer()), allocations))
            put("reason", reason); put("idempotencyKey", "advance-$sourceSubmissionId-${System.currentTimeMillis()}")
        }.toString()
        api.post("/api/fees/admin/advance/apply", payload, bearerToken = idToken)
    }
    override suspend fun reverseOrRefund(idToken: String, submissionId: String, kind: String, amountPaise: Long, allocations: List<FeeAllocationInputDto>, unallocatedPaise: Long, reason: String) {
        val payload = buildJsonObject {
            put("schoolId", schoolId); put("kind", kind); put("amountPaise", amountPaise)
            put("allocations", api.json.encodeToJsonElement(ListSerializer(FeeAllocationInputDto.serializer()), allocations))
            put("unallocatedPaise", unallocatedPaise); put("reason", reason)
            put("idempotencyKey", "$kind-$submissionId-${System.currentTimeMillis()}")
        }.toString()
        api.post("/api/fees/admin/submissions/${enc(submissionId)}/reverse", payload, bearerToken = idToken)
    }
    override suspend fun recordCounterPayment(idToken: String, studentId: String, amountPaise: Long, allocations: List<FeeAllocationInputDto>, paymentMode: String, idempotencyKey: String) {
        val payload = buildJsonObject {
            put("schoolId", schoolId); put("studentId", studentId); put("amountPaise", amountPaise)
            put("allocations", api.json.encodeToJsonElement(ListSerializer(FeeAllocationInputDto.serializer()), allocations))
            put("paymentMode", paymentMode); put("idempotencyKey", idempotencyKey)
        }.toString()
        api.post("/api/fees/admin/counter", payload, bearerToken = idToken)
    }
    override suspend fun loadFeeReceipt(
        bearerToken: String,
        receiptId: String,
    ): FeeReceiptDto {
        val raw = api.get(
            "/api/fees/receipts/${enc(receiptId)}?schoolId=${enc(schoolId)}",
            bearerToken = bearerToken,
        )
        return api.json.decodeFromString(FeeReceiptEnvelope.serializer(), raw).receipt
    }
}
