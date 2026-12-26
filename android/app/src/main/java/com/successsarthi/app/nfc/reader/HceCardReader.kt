package com.successsarthi.app.nfc.reader

import android.nfc.Tag
import android.nfc.tech.IsoDep
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.models.CredentialTypes
import com.successsarthi.app.nfc.models.NfcCardReader
import com.successsarthi.app.nfc.parser.HceCredentialParser
import com.successsarthi.app.nfc.protocol.ApduProtocol
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException

/**
 * Reads virtual student credentials from an Android Host Card Emulation (HCE)
 * device via ISO-DEP:
 *   1. SELECT AID  (00 A4 04 00 07 F0 39 41 48 14 81 00 00)
 *   2. GET TOKEN   (80 CA 00 00 00)
 */
class HceCardReader(
    private val tag: Tag,
    private val aidHex: String = ApduProtocol.DEFAULT_AID_HEX,
    private val timeoutMs: Int = 3500,
) : NfcCardReader {

    override suspend fun readCard(): CardReadResult = withContext(Dispatchers.IO) {
        val uidHex = ApduProtocol.bytesToHex(tag.id ?: ByteArray(0)).ifBlank { null }
        val isoDep = IsoDep.get(tag)
            ?: return@withContext CardReadResult(
                technology = "HCE / ISO-DEP",
                credentialType = CredentialTypes.HCE_TOKEN,
                credential = "",
                success = false,
                errorMessage = "Device does not expose ISO-DEP transport.",
                rawUidHex = uidHex,
            )

        try {
            isoDep.connect()
            isoDep.timeout = timeoutMs

            val selectCmd = ApduProtocol.buildSelectAidApdu(aidHex)
            val selectResp = isoDep.transceive(selectCmd)
            val selectSw = ApduProtocol.extractStatusWordHex(selectResp)
            if (!ApduProtocol.isSuccessResponse(selectResp)) {
                return@withContext CardReadResult(
                    technology = "HCE / ISO-DEP",
                    credentialType = CredentialTypes.HCE_TOKEN,
                    credential = "",
                    success = false,
                    errorMessage = "SELECT AID failed: ${ApduProtocol.statusWordLabel(selectSw)}",
                    rawUidHex = uidHex,
                    formatHint = "SELECT_SW=$selectSw",
                )
            }

            val tokenResp = isoDep.transceive(ApduProtocol.GET_CARD_TOKEN_COMMAND)
            HceCredentialParser.parse(tokenResp, rawUidHex = uidHex)
        } catch (e: IOException) {
            CardReadResult(
                technology = "HCE / ISO-DEP",
                credentialType = CredentialTypes.HCE_TOKEN,
                credential = "",
                success = false,
                errorMessage = "NFC connection lost or timed out. Hold both phones steady.",
                rawUidHex = uidHex,
                formatHint = e.javaClass.simpleName,
            )
        } catch (e: Exception) {
            CardReadResult(
                technology = "HCE / ISO-DEP",
                credentialType = CredentialTypes.HCE_TOKEN,
                credential = "",
                success = false,
                errorMessage = e.message ?: "Unable to read virtual HCE card.",
                rawUidHex = uidHex,
            )
        } finally {
            try {
                isoDep.close()
            } catch (_: Exception) {
                // Safe close
            }
        }
    }
}
