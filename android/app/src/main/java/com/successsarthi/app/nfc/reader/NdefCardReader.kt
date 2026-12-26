package com.successsarthi.app.nfc.reader

import android.nfc.Tag
import android.nfc.tech.Ndef
import android.nfc.tech.NfcA
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.models.CredentialTypes
import com.successsarthi.app.nfc.models.NfcCardReader
import com.successsarthi.app.nfc.parser.NdefCredentialParser
import com.successsarthi.app.nfc.protocol.ApduProtocol
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.IOException

/**
 * Reads physical NDEF-compatible 13.56 MHz tags (NTAG213 / NTAG215 / NTAG216 / NFC Type 2).
 * Never treats the hardware UID as strong student authentication.
 */
class NdefCardReader(
    private val tag: Tag,
) : NfcCardReader {

    override suspend fun readCard(): CardReadResult = withContext(Dispatchers.IO) {
        val uidHex = ApduProtocol.bytesToHex(tag.id ?: ByteArray(0)).ifBlank { null }
        val ndef = Ndef.get(tag)
            ?: return@withContext CardReadResult(
                technology = detectTagLabel(tag),
                credentialType = CredentialTypes.NDEF,
                credential = "",
                success = false,
                errorMessage = "Card does not contain an NDEF structure.",
                rawUidHex = uidHex,
            )

        val techLabel = buildString {
            append("NDEF")
            val ndefType = ndef.type
            if (!ndefType.isNullOrBlank()) {
                if (ndefType.contains("NFC_FORUM_TYPE_2", ignoreCase = true)) {
                    append(" / Type 2 (NTAG)")
                } else {
                    append(" / ").append(ndefType.substringAfterLast('.'))
                }
            }
        }

        try {
            ndef.connect()
            val message = ndef.ndefMessage ?: ndef.cachedNdefMessage
            NdefCredentialParser.parse(
                message = message,
                cardTechnology = techLabel,
                rawUidHex = uidHex,
            )
        } catch (_: IOException) {
            CardReadResult(
                technology = techLabel,
                credentialType = CredentialTypes.NDEF,
                credential = "",
                success = false,
                errorMessage = "Card moved away too quickly or timed out while reading NDEF.",
                rawUidHex = uidHex,
            )
        } catch (e: Exception) {
            CardReadResult(
                technology = techLabel,
                credentialType = CredentialTypes.NDEF,
                credential = "",
                success = false,
                errorMessage = e.message ?: "Failed to read NDEF card.",
                rawUidHex = uidHex,
            )
        } finally {
            try {
                ndef.close()
            } catch (_: Exception) {
                // Safe close
            }
        }
    }

    private fun detectTagLabel(tag: Tag): String {
        return when {
            NfcA.get(tag) != null -> "NFC-A (13.56 MHz)"
            else -> tag.techList.firstOrNull()?.substringAfterLast('.') ?: "Unknown NFC"
        }
    }
}
