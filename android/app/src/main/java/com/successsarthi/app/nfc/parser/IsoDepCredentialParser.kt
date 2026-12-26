package com.successsarthi.app.nfc.parser

import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.models.CredentialTypes
import com.successsarthi.app.nfc.protocol.ApduProtocol
import java.nio.charset.StandardCharsets

/**
 * Parses physical ISO-DEP (ISO 14443-4 / DESFire-class) responses safely.
 * Never assumes every physical ISO-DEP card supports the same APDU sequence.
 */
object IsoDepCredentialParser {
    fun parseApduCredential(
        responseApdu: ByteArray,
        historicalBytesHex: String?,
        rawUidHex: String?,
    ): CardReadResult {
        if (responseApdu.size < 2) {
            return CardReadResult(
                technology = "Physical ISO-DEP",
                credentialType = CredentialTypes.PHYSICAL_ISO_DEP,
                credential = "",
                success = false,
                errorMessage = "ISO-DEP card returned an empty APDU response.",
                rawUidHex = rawUidHex,
                formatHint = historicalBytesHex?.let { "ATS=$it" },
            )
        }

        val swHex = ApduProtocol.extractStatusWordHex(responseApdu)
        if (!ApduProtocol.isSuccessResponse(responseApdu)) {
            return CardReadResult(
                technology = "Physical ISO-DEP",
                credentialType = CredentialTypes.PHYSICAL_ISO_DEP,
                credential = "",
                success = false,
                errorMessage = "Physical ISO-DEP card did not recognize the school applet (${ApduProtocol.statusWordLabel(swHex)}).",
                rawUidHex = rawUidHex,
                formatHint = "SW=$swHex${historicalBytesHex?.let { ",ATS=$it" }.orEmpty()}",
            )
        }

        val payload = ApduProtocol.extractPayload(responseApdu)
        val credential = String(payload, StandardCharsets.UTF_8).trim()
        if (credential.length < 4 || credential.length > 128) {
            return CardReadResult(
                technology = "Physical ISO-DEP",
                credentialType = CredentialTypes.PHYSICAL_ISO_DEP,
                credential = "",
                success = false,
                errorMessage = "Physical ISO-DEP card returned an unrecognized credential format.",
                rawUidHex = rawUidHex,
                formatHint = "SW=9000,LEN=${payload.size}",
            )
        }

        return CardReadResult(
            technology = "Physical ISO-DEP",
            credentialType = CredentialTypes.PHYSICAL_ISO_DEP,
            credential = credential,
            success = true,
            rawUidHex = rawUidHex,
            formatHint = "ISO_DEP_APDU${historicalBytesHex?.let { "/ATS=$it" }.orEmpty()}",
        )
    }
}
