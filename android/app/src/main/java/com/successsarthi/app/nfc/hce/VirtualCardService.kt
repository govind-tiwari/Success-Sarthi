package com.successsarthi.app.nfc.hce

import android.nfc.cardemulation.HostApduService
import android.os.Bundle
import com.successsarthi.app.nfc.protocol.ApduProtocol
import java.nio.charset.StandardCharsets

/**
 * Android Host Card Emulation (HCE) service for virtual student card testing (PRD Section 6).
 *
 * Security rules:
 * - Only responds with credential when user is authenticated, card is not revoked, and emulation is enabled.
 * - Never exposes student passwords or PII.
 * - Invalid AID returns 6A 82; disabled/revoked returns 69 85; unsupported APDU returns 6D 00.
 */
class VirtualCardService : HostApduService() {

    private var aidSelected = false

    override fun processCommandApdu(commandApdu: ByteArray?, extras: Bundle?): ByteArray {
        if (commandApdu == null || commandApdu.isEmpty()) {
            return ApduProtocol.SW_WRONG_LENGTH
        }

        val cmdHex = ApduProtocol.bytesToHex(commandApdu)
        val runtime = VirtualCardStateHolder.state.value

        if (ApduProtocol.isSelectAidCommand(commandApdu)) {
            val requestedAid = ApduProtocol.extractSelectedAidHex(commandApdu)
            if (requestedAid.equals(runtime.aidHex, ignoreCase = true) ||
                requestedAid.equals(ApduProtocol.DEFAULT_AID_HEX, ignoreCase = true)
            ) {
                if (!runtime.isAuthenticated || !runtime.isEnabled || runtime.isRevoked || runtime.credential.isBlank()) {
                    aidSelected = false
                    VirtualCardStateHolder.appendLog("RX", "SELECT AID (blocked)", cmdHex, "6985")
                    return ApduProtocol.SW_CONDITIONS_NOT_SATISFIED
                }
                aidSelected = true
                VirtualCardStateHolder.appendLog("RX->TX", "SELECT AID", cmdHex, "9000")
                return ApduProtocol.SW_OK
            }
            aidSelected = false
            VirtualCardStateHolder.appendLog("RX", "SELECT INVALID AID", cmdHex, "6A82")
            return ApduProtocol.SW_FILE_NOT_FOUND
        }

        if (ApduProtocol.isGetCardTokenCommand(commandApdu)) {
            if (!aidSelected || !runtime.isAuthenticated || !runtime.isEnabled || runtime.isRevoked || runtime.credential.isBlank()) {
                VirtualCardStateHolder.appendLog("RX", "GET CARD TOKEN (denied)", cmdHex, "6985")
                return ApduProtocol.SW_CONDITIONS_NOT_SATISFIED
            }
            val tokenBytes = runtime.credential.toByteArray(StandardCharsets.UTF_8)
            VirtualCardStateHolder.appendLog("TX", "GET CARD TOKEN", runtime.credential, "9000")
            return tokenBytes + ApduProtocol.SW_OK
        }

        VirtualCardStateHolder.appendLog("RX", "UNSUPPORTED APDU", cmdHex, "6D00")
        return ApduProtocol.SW_INS_NOT_SUPPORTED
    }

    override fun onDeactivated(reason: Int) {
        aidSelected = false
        val label = if (reason == DEACTIVATION_LINK_LOSS) "LINK_LOSS" else "DESELECTED"
        VirtualCardStateHolder.appendLog("SYS", "DEACTIVATED ($label)", "-", "-")
    }
}
