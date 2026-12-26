package com.successsarthi.app.nfc.models

/**
 * Canonical credential types accepted across Success Sarthi NFC flows (PRD Section 7).
 */
object CredentialTypes {
    const val HCE_TOKEN = "HCE_TOKEN"
    const val NDEF = "NDEF"
    const val PHYSICAL_ISO_DEP = "PHYSICAL_ISO_DEP"
    const val RAW_UID = "RAW_UID"
}

/**
 * Common normalized result returned by every NFC card reader implementation
 * (HCE/ISO-DEP, Physical ISO-DEP, NDEF/NTAG213/215/216).
 */
data class CardReadResult(
    val technology: String,
    val credentialType: String,
    val credential: String,
    val success: Boolean,
    val errorMessage: String? = null,
    val rawUidHex: String? = null,
    val formatHint: String? = null,
)

/**
 * Common interface implemented by technology-specific card readers.
 */
interface NfcCardReader {
    suspend fun readCard(): CardReadResult
}
