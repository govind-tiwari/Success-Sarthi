package com.successsarthi.app.nfc.parser

import android.net.Uri
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.models.CredentialTypes
import java.nio.charset.StandardCharsets

/**
 * Parses NDEF records from NFC Type 2 / NTAG213 / NTAG215 / NTAG216 cards.
 * Never assumes raw NDEF payload is a student ID blindly: validates MIME, Text,
 * or URI credential formats and preserves format metadata for backend auditing.
 */
object NdefCredentialParser {
    const val MIME_SARTHI_CARD = "application/vnd.successsarthi.card"
    private const val URI_PREFIX_TOKEN = "ss-card:"

    private val URI_PREFIX_MAP = listOf(
        "", "http://www.", "https://www.", "http://", "https://", "tel:", "mailto:",
        "ftp://anonymous:anonymous@", "ftp://ftp.", "ftps://", "sftp://", "smb://",
        "nfs://", "ftp://", "dav://", "news:", "telnet://", "imap:", "rtsp://",
        "urn:", "pop:", "sip:", "sips:", "tftp:", "btspp://", "btl2cap://",
        "btgoep://", "tcpobex://", "irdaobex://", "file://", "urn:epc:id:",
        "urn:epc:tag:", "urn:epc:pat:", "urn:epc:raw:", "urn:epc:", "urn:nfc:",
    )

    fun parse(
        message: NdefMessage?,
        cardTechnology: String,
        rawUidHex: String? = null,
    ): CardReadResult {
        val records = message?.records
        if (records.isNullOrEmpty()) {
            return CardReadResult(
                technology = cardTechnology,
                credentialType = CredentialTypes.NDEF,
                credential = "",
                success = false,
                errorMessage = "NDEF card is blank or has no readable records.",
                rawUidHex = rawUidHex,
            )
        }

        // Priority 1: Dedicated Success Sarthi MIME record
        for (record in records) {
            if (record.tnf == NdefRecord.TNF_MIME_MEDIA) {
                val mime = String(record.type, StandardCharsets.US_ASCII).lowercase()
                if (mime == MIME_SARTHI_CARD) {
                    val value = String(record.payload, StandardCharsets.UTF_8).trim()
                    if (isValidCredentialShape(value)) {
                        return CardReadResult(
                            technology = cardTechnology,
                            credentialType = CredentialTypes.NDEF,
                            credential = value,
                            success = true,
                            rawUidHex = rawUidHex,
                            formatHint = "NDEF_MIME:$MIME_SARTHI_CARD",
                        )
                    }
                }
            }
        }

        // Priority 2: Well-known URI record (e.g. ss-card:NTAG-04A2-8811 or https://.../card?c=...)
        for (record in records) {
            if (record.tnf == NdefRecord.TNF_WELL_KNOWN && record.type.contentEquals(NdefRecord.RTD_URI)) {
                val uriText = decodeUriRecord(record.payload) ?: continue
                val extracted = extractCredentialFromUri(uriText)
                if (extracted != null && isValidCredentialShape(extracted)) {
                    return CardReadResult(
                        technology = cardTechnology,
                        credentialType = CredentialTypes.NDEF,
                        credential = extracted,
                        success = true,
                        rawUidHex = rawUidHex,
                        formatHint = "NDEF_URI",
                    )
                }
            }
        }

        // Priority 3: Well-known Text record (e.g. "CARD:NTAG-04A2-8811" or provisioned token)
        for (record in records) {
            if (record.tnf == NdefRecord.TNF_WELL_KNOWN && record.type.contentEquals(NdefRecord.RTD_TEXT)) {
                val text = decodeTextRecord(record.payload)?.trim() ?: continue
                val normalized = if (text.startsWith("CARD:", ignoreCase = true)) {
                    text.substringAfter(':').trim()
                } else {
                    text
                }
                if (isValidCredentialShape(normalized)) {
                    return CardReadResult(
                        technology = cardTechnology,
                        credentialType = CredentialTypes.NDEF,
                        credential = normalized,
                        success = true,
                        rawUidHex = rawUidHex,
                        formatHint = "NDEF_TEXT",
                    )
                }
            }
        }

        return CardReadResult(
            technology = cardTechnology,
            credentialType = CredentialTypes.NDEF,
            credential = "",
            success = false,
            errorMessage = "NDEF record found, but it does not contain a valid Success Sarthi card credential.",
            rawUidHex = rawUidHex,
            formatHint = "NDEF_UNRECOGNIZED",
        )
    }

    private fun decodeTextRecord(payload: ByteArray): String? {
        if (payload.isEmpty()) return null
        val status = payload[0].toInt() and 0xFF
        val isUtf16 = (status and 0x80) != 0
        val langLength = status and 0x3F
        if (payload.size <= 1 + langLength) return null
        val charset = if (isUtf16) StandardCharsets.UTF_16 else StandardCharsets.UTF_8
        return String(payload, 1 + langLength, payload.size - 1 - langLength, charset)
    }

    private fun decodeUriRecord(payload: ByteArray): String? {
        if (payload.isEmpty()) return null
        val prefixIndex = payload[0].toInt() and 0xFF
        val prefix = URI_PREFIX_MAP.getOrElse(prefixIndex) { "" }
        val rest = String(payload, 1, payload.size - 1, StandardCharsets.UTF_8)
        return prefix + rest
    }

    private fun extractCredentialFromUri(uriText: String): String? {
        if (uriText.startsWith(URI_PREFIX_TOKEN, ignoreCase = true)) {
            return uriText.substring(URI_PREFIX_TOKEN.length).trim()
        }
        return try {
            val uri = Uri.parse(uriText)
            uri.getQueryParameter("credential")
                ?: uri.getQueryParameter("token")
                ?: uri.getQueryParameter("card")
                ?: uri.getQueryParameter("c")
        } catch (_: Exception) {
            null
        }
    }

    private fun isValidCredentialShape(value: String): Boolean {
        if (value.length !in 4..128) return false
        // Reject raw multi-line text or JSON blobs that aren't provisioned card credentials
        return !value.contains('\n') && !value.contains('\r')
    }
}
