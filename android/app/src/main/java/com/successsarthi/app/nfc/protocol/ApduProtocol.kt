package com.successsarthi.app.nfc.protocol

/**
 * APDU command and status-word helpers for Success Sarthi HCE and ISO-DEP communication.
 * Matches PRD Section 6:
 *   AID:            F0394148148100
 *   SELECT AID:     00 A4 04 00 07 F0 39 41 48 14 81 00 00
 *   GET CARD TOKEN: 80 CA 00 00 00
 */
object ApduProtocol {
    const val DEFAULT_AID_HEX = "F0394148148100"
    const val DEV_TEST_CREDENTIAL = "TEST-CARD-1001"

    // ISO 7816-4 Status Words
    val SW_OK = byteArrayOf(0x90.toByte(), 0x00.toByte())
    val SW_FILE_NOT_FOUND = byteArrayOf(0x6A.toByte(), 0x82.toByte()) // Invalid AID
    val SW_INS_NOT_SUPPORTED = byteArrayOf(0x6D.toByte(), 0x00.toByte()) // Unsupported APDU
    val SW_CLA_NOT_SUPPORTED = byteArrayOf(0x6E.toByte(), 0x00.toByte())
    val SW_CONDITIONS_NOT_SATISFIED = byteArrayOf(0x69.toByte(), 0x85.toByte()) // Disabled/revoked/unauth
    val SW_WRONG_LENGTH = byteArrayOf(0x67.toByte(), 0x00.toByte())
    val SW_UNKNOWN = byteArrayOf(0x6F.toByte(), 0x00.toByte())

    // Commands
    val SELECT_AID_COMMAND: ByteArray = buildSelectAidApdu(DEFAULT_AID_HEX)
    val GET_CARD_TOKEN_COMMAND: ByteArray = byteArrayOf(
        0x80.toByte(),
        0xCA.toByte(),
        0x00.toByte(),
        0x00.toByte(),
        0x00.toByte(),
    )

    fun buildSelectAidApdu(aidHex: String): ByteArray {
        val aid = hexToBytes(aidHex)
        return byteArrayOf(
            0x00.toByte(), // CLA
            0xA4.toByte(), // INS: SELECT
            0x04.toByte(), // P1: Select by DF Name (AID)
            0x00.toByte(), // P2: First or only occurrence
            aid.size.toByte(), // Lc
        ) + aid + byteArrayOf(0x00.toByte()) // Le
    }

    fun isSelectAidCommand(apdu: ByteArray): Boolean {
        return apdu.size >= 5 &&
            apdu[0] == 0x00.toByte() &&
            apdu[1] == 0xA4.toByte() &&
            apdu[2] == 0x04.toByte()
    }

    fun extractSelectedAidHex(apdu: ByteArray): String? {
        if (!isSelectAidCommand(apdu)) return null
        val lc = apdu[4].toInt() and 0xFF
        if (lc <= 0 || apdu.size < 5 + lc) return null
        return bytesToHex(apdu.copyOfRange(5, 5 + lc))
    }

    fun isGetCardTokenCommand(apdu: ByteArray): Boolean {
        return apdu.size >= 4 &&
            apdu[0] == 0x80.toByte() &&
            apdu[1] == 0xCA.toByte() &&
            apdu[2] == 0x00.toByte() &&
            apdu[3] == 0x00.toByte()
    }

    fun isSuccessResponse(response: ByteArray): Boolean {
        return response.size >= 2 &&
            response[response.size - 2] == 0x90.toByte() &&
            response[response.size - 1] == 0x00.toByte()
    }

    fun extractStatusWordHex(response: ByteArray): String {
        if (response.size < 2) return ""
        return bytesToHex(response.copyOfRange(response.size - 2, response.size))
    }

    fun extractPayload(response: ByteArray): ByteArray {
        if (response.size <= 2) return ByteArray(0)
        return response.copyOfRange(0, response.size - 2)
    }

    fun statusWordLabel(swHex: String): String = when (swHex.uppercase()) {
        "9000" -> "Success (9000)"
        "6A82" -> "AID not found (6A82)"
        "6D00" -> "Unsupported APDU (6D00)"
        "6E00" -> "Unsupported CLA (6E00)"
        "6985" -> "Card disabled or revoked (6985)"
        "6700" -> "Invalid APDU length (6700)"
        else -> "Error ($swHex)"
    }

    fun hexToBytes(hex: String): ByteArray {
        val clean = hex.replace(" ", "").replace(":", "").uppercase()
        require(clean.length % 2 == 0) { "Hex string must have even length" }
        return ByteArray(clean.length / 2) { i ->
            clean.substring(i * 2, i * 2 + 2).toInt(16).toByte()
        }
    }

    fun bytesToHex(bytes: ByteArray): String {
        return bytes.joinToString("") { "%02X".format(it) }
    }

    /**
     * Normalizes hardware NFC UIDs identically to Web/Backend: strips ':', '-', and whitespace,
     * and converts to uppercase hex (e.g., "04:a2:88:11" -> "04A28811").
     */
    fun normalizeNfcIdentifier(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        return raw.replace(Regex("[:\\-\\s]+"), "").uppercase()
    }
}
