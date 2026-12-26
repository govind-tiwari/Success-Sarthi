package com.successsarthi.app.nfc.parser

import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.models.CredentialTypes
import com.successsarthi.app.nfc.protocol.ApduProtocol
import java.nio.charset.StandardCharsets

/**
 * Parses raw APDU response bytes returned by an Android HCE virtual card service.
 * Expects UTF-8 credential payload followed by status word 90 00.
 */
object HceCredentialParser {
    fun parse(
        responseApdu: ByteArray,
        rawUidHex: String? = null,
    ): CardReadResult {
        if (responseApdu.size < 2) {
            return CardReadResult(
                technology = "HCE / ISO-DEP",
                credentialType = CredentialTypes.HCE_TOKEN,
                credential = "",
                success = false,
                errorMessage = "Empty or truncated APDU response from virtual card.",
                rawUidHex = rawUidHex,
            )
        }
        val swHex = ApduProtocol.extractStatusWordHex(responseApdu)
        if (!ApduProtocol.isSuccessResponse(responseApdu)) {
            return CardReadResult(
                technology = "HCE / ISO-DEP",
                credentialType = CredentialTypes.HCE_TOKEN,
                credential = "",
                success = false,
                errorMessage = "Virtual card rejected command: ${ApduProtocol.statusWordLabel(swHex)}",
                rawUidHex = rawUidHex,
                formatHint = "SW=$swHex",
            )
        }

        val payloadBytes = ApduProtocol.extractPayload(responseApdu)
        val credential = String(payloadBytes, StandardCharsets.UTF_8).trim()
        if (credential.length < 4 || credential.length > 128) {
            return CardReadResult(
                technology = "HCE / ISO-DEP",
                credentialType = CredentialTypes.HCE_TOKEN,
                credential = "",
                success = false,
                errorMessage = "Virtual card returned an invalid credential payload.",
                rawUidHex = rawUidHex,
                formatHint = "SW=9000,LEN=${payloadBytes.size}",
            )
        }

        return CardReadResult(
            technology = "HCE / ISO-DEP",
            credentialType = CredentialTypes.HCE_TOKEN,
            credential = credential,
            success = true,
            rawUidHex = rawUidHex,
            formatHint = "APDU_GET_TOKEN/AID=${ApduProtocol.DEFAULT_AID_HEX}",
        )
    }
}
