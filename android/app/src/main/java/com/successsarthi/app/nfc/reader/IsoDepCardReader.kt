package com.successsarthi.app.nfc.reader

import android.nfc.Tag
import android.nfc.tech.IsoDep
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.models.CredentialTypes
import com.successsarthi.app.nfc.models.NfcCardReader
import com.successsarthi.app.nfc.parser.IsoDepCredentialParser
import com.successsarthi.app.nfc.protocol.ApduProtocol
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException

/**
 * Reads physical ISO-DEP (ISO 14443-4 / DESFire-class) smartcards.
 * Safely identifies unsupported applets/authentication requirements instead of
 * assuming every ISO-DEP card accepts identical APDU commands.
 */
class IsoDepCardReader(
    private val tag: Tag,
    private val aidHex: String = ApduProtocol.DEFAULT_AID_HEX,
    private val timeoutMs: Int = 3500,
) : NfcCardReader {

    override suspend fun readCard(): CardReadResult = withContext(Dispatchers.IO) {
        val uidHex = ApduProtocol.bytesToHex(tag.id ?: ByteArray(0)).ifBlank { null }
        val isoDep = IsoDep.get(tag)
            ?: return@withContext CardReadResult(
                technology = "Physical ISO-DEP",
                credentialType = CredentialTypes.PHYSICAL_ISO_DEP,
                credential = "",
                success = false,
                errorMessage = "Card does not support ISO-DEP (ISO 14443-4).",
                rawUidHex = uidHex,
            )

        try {
            isoDep.connect()
            isoDep.timeout = timeoutMs
            val histHex = isoDep.historicalBytes?.let { ApduProtocol.bytesToHex(it) }?.ifBlank { null }
                ?: isoDep.hiLayerResponse?.let { ApduProtocol.bytesToHex(it) }?.ifBlank { null }

            val selectResp = isoDep.transceive(ApduProtocol.buildSelectAidApdu(aidHex))
            val selectSw = ApduProtocol.extractStatusWordHex(selectResp)
            if (!ApduProtocol.isSuccessResponse(selectResp)) {
                return@withContext CardReadResult(
                    technology = "Physical ISO-DEP",
                    credentialType = CredentialTypes.PHYSICAL_ISO_DEP,
                    credential = "",
                    success = false,
                    errorMessage = "Physical ISO-DEP card detected, but school applet/key is not provisioned (${ApduProtocol.statusWordLabel(selectSw)}).",
                    rawUidHex = uidHex,
                    formatHint = "SELECT_SW=$selectSw${histHex?.let { ",ATS=$it" }.orEmpty()}",
                )
            }

            val tokenResp = isoDep.transceive(ApduProtocol.GET_CARD_TOKEN_COMMAND)
            IsoDepCredentialParser.parseApduCredential(
                responseApdu = tokenResp,
                historicalBytesHex = histHex,
                rawUidHex = uidHex,
            )
        } catch (_: IOException) {
            CardReadResult(
                technology = "Physical ISO-DEP",
                credentialType = CredentialTypes.PHYSICAL_ISO_DEP,
                credential = "",
                success = false,
                errorMessage = "ISO-DEP connection timed out or card moved away.",
                rawUidHex = uidHex,
            )
        } catch (e: Exception) {
            CardReadResult(
                technology = "Physical ISO-DEP",
                credentialType = CredentialTypes.PHYSICAL_ISO_DEP,
                credential = "",
                success = false,
                errorMessage = e.message ?: "Unsupported physical ISO-DEP card.",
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
