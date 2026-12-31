package com.successsarthi.app.attendance

import com.successsarthi.app.data.model.CardReaderDevice
import com.successsarthi.app.data.network.ApiException
import com.successsarthi.app.data.repository.SchoolRepository
import com.successsarthi.app.data.session.SessionStore
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.protocol.ApduProtocol
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/**
 * Technology-independent Attendance Processor (PRD Section 8).
 *
 * Responsibilities:
 * - Receives normalized CardReadResult from ANY reader (HCE, NDEF, Physical ISO-DEP).
 * - Never parses APDUs or NDEF bytes.
 * - Never decides present/absent/late locally — delegates strictly to backend APIs.
 * - Attaches readerId, sessionId, unique clientEventId, and IST timestamp.
 * - Queues pending events locally ONLY when offline mode is enabled (clearly marked Pending Synchronization).
 */
class AttendanceProcessor(
    private val schoolId: String,
    private val repository: SchoolRepository,
    private val sessionStore: SessionStore,
) {
    suspend fun processCardTap(
        idToken: String,
        cardResult: CardReadResult,
        reader: CardReaderDevice?,
        session: AttendanceSessionOption?,
        offlineQueueEnabled: Boolean,
        simulateOffline: Boolean = false,
    ): AttendanceProcessResult {
        val nowMs = System.currentTimeMillis()
        val clientEventId = "nfc-${UUID.randomUUID()}"

        // 1. Validate local read/parse result
        if (!cardResult.success) {
            val errText = cardResult.errorMessage.orEmpty()
            val isLinkLoss = errText.contains("connection lost", ignoreCase = true) ||
                errText.contains("timed out", ignoreCase = true) ||
                errText.contains("moved away", ignoreCase = true) ||
                cardResult.formatHint == "IOException" ||
                cardResult.formatHint == "TagLostException"
            val isUnsupported = cardResult.credentialType.equals("UNSUPPORTED", ignoreCase = true) ||
                errText.contains("not yet provisioned", ignoreCase = true) ||
                errText.contains("applet", ignoreCase = true)
            val outcome = when {
                isLinkLoss -> AttendanceOutcome.NETWORK_ERROR
                isUnsupported -> AttendanceOutcome.UNSUPPORTED_CARD
                else -> AttendanceOutcome.INVALID_CARD
            }
            val title = if (isLinkLoss) "Tap Interrupted — Hold Steady" else outcome.label
            return AttendanceProcessResult(
                outcome = outcome,
                title = title,
                message = cardResult.errorMessage ?: "Could not read a valid credential from this card.",
                technology = cardResult.technology,
                credentialType = cardResult.credentialType,
                credentialPreview = cardResult.rawUidHex?.let { "UID $it" }.orEmpty(),
                clientEventId = clientEventId,
                timestampMs = nowMs,
            )
        }

        // 2. Simulated offline queue mode (matches Web "Simulate Offline" toggle)
        val normalizedCredentialEarly = if (cardResult.credentialType.equals("RAW_UID", ignoreCase = true)) {
            ApduProtocol.normalizeNfcIdentifier(cardResult.credential)
        } else {
            cardResult.credential.trim()
        }
        if (simulateOffline) {
            val queuedRequest = NfcTapRequest(
                schoolId = schoolId,
                readerId = reader?.id?.ifBlank { "unknown" } ?: "unknown",
                credentialType = cardResult.credentialType,
                credential = normalizedCredentialEarly,
                technology = cardResult.technology,
                sessionId = session?.id?.ifBlank { defaultSessionId() } ?: defaultSessionId(),
                clientEventId = clientEventId,
                timestamp = formatIsoIst(nowMs),
            )
            val current = sessionStore.loadPendingNfcTaps()
            sessionStore.savePendingNfcTaps(listOf(queuedRequest) + current.take(99))
            return AttendanceProcessResult(
                outcome = AttendanceOutcome.PENDING_SYNC,
                title = "Saved to Offline Queue",
                message = "Card ${maskCredential(normalizedCredentialEarly)} queued locally. Attendance will be confirmed after syncing to the server.",
                technology = cardResult.technology,
                credentialType = cardResult.credentialType,
                credentialPreview = maskCredential(normalizedCredentialEarly),
                clientEventId = clientEventId,
                timestampMs = nowMs,
            )
        }

        // 3. Check reader device authorization before sending
        if (reader == null || !reader.approved) {
            return AttendanceProcessResult(
                outcome = AttendanceOutcome.READER_UNAUTHORIZED,
                title = AttendanceOutcome.READER_UNAUTHORIZED.label,
                message = "Reader \"${reader?.name ?: "Unregistered"}\" is not approved by Admin.",
                technology = cardResult.technology,
                credentialType = cardResult.credentialType,
                credentialPreview = maskCredential(cardResult.credential),
                clientEventId = clientEventId,
                timestampMs = nowMs,
            )
        }

        // 4. Build backend request payload (authoritative attendance decision happens on server)
        val normalizedCredential = normalizedCredentialEarly
        val request = NfcTapRequest(
            schoolId = schoolId,
            readerId = reader.id,
            credentialType = cardResult.credentialType,
            credential = normalizedCredential,
            technology = cardResult.technology,
            sessionId = session?.id?.ifBlank { defaultSessionId() } ?: defaultSessionId(),
            clientEventId = clientEventId,
            timestamp = formatIsoIst(nowMs),
        )

        return try {
            val resp = repository.submitNfcTap(idToken, request)
            mapApiResponse(resp, cardResult, clientEventId, nowMs)
        } catch (e: IOException) {
            handleNetworkFailure(request, cardResult, offlineQueueEnabled, e.message, nowMs)
        } catch (e: ApiException) {
            if (e.statusCode == 503 && offlineQueueEnabled) {
                handleNetworkFailure(request, cardResult, true, e.message, nowMs)
            } else {
                AttendanceProcessResult(
                    outcome = if (e.statusCode == 403) AttendanceOutcome.READER_UNAUTHORIZED else AttendanceOutcome.NETWORK_ERROR,
                    title = if (e.statusCode == 403) AttendanceOutcome.READER_UNAUTHORIZED.label else AttendanceOutcome.NETWORK_ERROR.label,
                    message = e.message,
                    technology = cardResult.technology,
                    credentialType = cardResult.credentialType,
                    credentialPreview = maskCredential(cardResult.credential),
                    clientEventId = clientEventId,
                    timestampMs = nowMs,
                )
            }
        } catch (e: Exception) {
            handleNetworkFailure(request, cardResult, offlineQueueEnabled, e.message, nowMs)
        }
    }

    suspend fun getPendingQueue(): List<NfcTapRequest> = sessionStore.loadPendingNfcTaps()

    suspend fun syncPendingQueue(idToken: String): Pair<Int, List<AttendanceProcessResult>> {
        val pending = sessionStore.loadPendingNfcTaps()
        if (pending.isEmpty()) return 0 to emptyList()

        val syncResp = repository.syncOfflineNfcTaps(idToken, pending)
        val mapped = syncResp.results.mapIndexed { idx, res ->
            val src = pending.getOrNull(idx)
            mapApiResponse(
                resp = res,
                cardResult = CardReadResult(
                    technology = src?.technology ?: res.technology,
                    credentialType = src?.credentialType ?: res.credentialType,
                    credential = src?.credential.orEmpty(),
                    success = true,
                ),
                clientEventId = src?.clientEventId ?: res.clientEventId.orEmpty(),
                nowMs = System.currentTimeMillis(),
            )
        }
        // Keep events that were not returned or failed with transient SERVER_ERROR / NETWORK_ERROR
        val remaining = if (syncResp.results.isEmpty()) {
            pending
        } else {
            pending.filterIndexed { idx, _ ->
                val outcome = mapped.getOrNull(idx)?.outcome
                outcome == null || outcome == AttendanceOutcome.NETWORK_ERROR
            }
        }
        sessionStore.savePendingNfcTaps(remaining)
        return syncResp.syncedCount to mapped
    }

    private suspend fun handleNetworkFailure(
        request: NfcTapRequest,
        cardResult: CardReadResult,
        offlineQueueEnabled: Boolean,
        errorDetail: String?,
        nowMs: Long,
    ): AttendanceProcessResult {
        if (offlineQueueEnabled) {
            val current = sessionStore.loadPendingNfcTaps()
            sessionStore.savePendingNfcTaps(listOf(request) + current.take(99))
            return AttendanceProcessResult(
                outcome = AttendanceOutcome.PENDING_SYNC,
                title = AttendanceOutcome.PENDING_SYNC.label,
                message = "Saved locally while offline. Not confirmed until synchronized and validated by backend.",
                technology = cardResult.technology,
                credentialType = cardResult.credentialType,
                credentialPreview = maskCredential(cardResult.credential),
                clientEventId = request.clientEventId,
                timestampMs = nowMs,
            )
        }
        return AttendanceProcessResult(
            outcome = AttendanceOutcome.NETWORK_ERROR,
            title = AttendanceOutcome.NETWORK_ERROR.label,
            message = errorDetail ?: "Unable to reach Success Sarthi backend.",
            technology = cardResult.technology,
            credentialType = cardResult.credentialType,
            credentialPreview = maskCredential(cardResult.credential),
            clientEventId = request.clientEventId,
            timestampMs = nowMs,
        )
    }

    private fun mapApiResponse(
        resp: NfcTapApiResponse,
        cardResult: CardReadResult,
        clientEventId: String,
        nowMs: Long,
    ): AttendanceProcessResult {
        val outcome = when (resp.status.uppercase()) {
            "MARKED" -> AttendanceOutcome.MARKED
            "ALREADY_MARKED" -> AttendanceOutcome.ALREADY_MARKED
            "UNKNOWN_CARD" -> AttendanceOutcome.UNKNOWN_CARD
            "INVALID_CARD" -> AttendanceOutcome.INVALID_CARD
            "READER_UNAUTHORIZED" -> AttendanceOutcome.READER_UNAUTHORIZED
            "CARD_REVOKED" -> AttendanceOutcome.CARD_REVOKED
            "UNSUPPORTED_CARD" -> AttendanceOutcome.UNSUPPORTED_CARD
            "SERVER_ERROR" -> AttendanceOutcome.NETWORK_ERROR
            else -> if (resp.success) AttendanceOutcome.MARKED else AttendanceOutcome.NETWORK_ERROR
        }

        val title = when {
            resp.status.equals("SERVER_ERROR", ignoreCase = true) -> "Server Error"
            outcome == AttendanceOutcome.ALREADY_MARKED -> "Already Tapped In"
            outcome == AttendanceOutcome.MARKED -> {
                when (resp.attendance?.status?.uppercase()) {
                    "TAP_OUT" -> "Tapped Out"
                    "LATE" -> "Present (Late)"
                    else -> "Present"
                }
            }
            else -> outcome.label
        }

        val studentLoginId = resp.student?.let { s ->
            s.loginId.ifBlank { s.id.ifBlank { null } }
        }

        return AttendanceProcessResult(
            outcome = outcome,
            title = title,
            message = resp.message.ifBlank { resp.error ?: title },
            studentId = resp.student?.id?.ifBlank { null },
            studentName = resp.student?.name?.ifBlank { null },
            studentLoginId = studentLoginId,
            className = resp.student?.className?.ifBlank { null },
            dateKey = resp.attendance?.dateKey?.ifBlank { null },
            attendanceStatus = resp.attendance?.status?.ifBlank { null },
            technology = resp.technology.ifBlank { cardResult.technology },
            credentialType = resp.credentialType.ifBlank { cardResult.credentialType },
            credentialPreview = maskCredential(cardResult.credential),
            clientEventId = resp.clientEventId ?: clientEventId,
            timestampMs = resp.attendance?.timestampMs?.takeIf { it > 0L } ?: nowMs,
            idempotentReplay = resp.idempotentReplay,
        )
    }

    private fun maskCredential(credential: String): String {
        val trimmed = credential.trim()
        if (trimmed.length <= 6) return trimmed
        return "${trimmed.take(4)}…${trimmed.takeLast(4)}"
    }

    private fun defaultSessionId(): String {
        val df = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("Asia/Kolkata")
        }
        return "morning-gate-${df.format(Date())}"
    }

    private fun formatIsoIst(ms: Long): String {
        val df = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("Asia/Kolkata")
        }
        return df.format(Date(ms))
    }
}
