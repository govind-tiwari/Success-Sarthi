package com.successsarthi.app.nfc.reader

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.nfc.tech.Ndef
import android.nfc.tech.NfcA
import android.nfc.tech.NfcB
import android.nfc.tech.NfcV
import android.os.Bundle
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.models.CredentialTypes
import com.successsarthi.app.nfc.protocol.ApduProtocol
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

enum class NfcHardwareStatus {
    AVAILABLE_ENABLED,
    AVAILABLE_DISABLED,
    UNAVAILABLE,
}

/**
 * Lifecycle-aware NFC Reader Mode manager using NfcAdapter.enableReaderMode().
 * - Supports NFC-A, NFC-B, NFC-V (13.56 MHz) plus ISO-DEP (HCE + physical) and NDEF (NTAG213/215/216).
 * - Debounces repeated taps of the same tag while resting on the back of the phone.
 * - Starts scanning strictly while the Reader screen is active & resumed.
 */
class NfcReaderManager(
    private val context: Context,
) {
    private val nfcAdapter: NfcAdapter? = NfcAdapter.getDefaultAdapter(context)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    @Volatile
    private var lastTagSignature: String = ""

    @Volatile
    private var lastTagTimestampMs: Long = 0L

    @Volatile
    private var isReadingTag: Boolean = false

    var debounceWindowMs: Long = 3500L

    fun getHardwareStatus(): NfcHardwareStatus {
        val adapter = nfcAdapter ?: return NfcHardwareStatus.UNAVAILABLE
        return if (adapter.isEnabled) {
            NfcHardwareStatus.AVAILABLE_ENABLED
        } else {
            NfcHardwareStatus.AVAILABLE_DISABLED
        }
    }

    fun isHceSupported(): Boolean {
        return context.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION)
    }

    fun startReaderMode(
        activity: Activity,
        allowDevUidFallback: Boolean,
        onCardRead: (CardReadResult) -> Unit,
    ): Boolean {
        val adapter = nfcAdapter ?: return false
        if (!adapter.isEnabled) return false

        val flags = NfcAdapter.FLAG_READER_NFC_A or
            NfcAdapter.FLAG_READER_NFC_B or
            NfcAdapter.FLAG_READER_NFC_V or
            NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK or
            NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS

        val extras = Bundle().apply {
            putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 400)
        }

        val callback = NfcAdapter.ReaderCallback { tag ->
            handleDiscoveredTag(tag, allowDevUidFallback, onCardRead)
        }

        return try {
            adapter.enableReaderMode(activity, callback, flags, extras)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun stopReaderMode(activity: Activity) {
        try {
            nfcAdapter?.disableReaderMode(activity)
        } catch (_: Exception) {
            // Safe no-op on devices without NFC
        }
    }

    private fun handleDiscoveredTag(
        tag: Tag,
        allowDevUidFallback: Boolean,
        onCardRead: (CardReadResult) -> Unit,
    ) {
        val uidHex = ApduProtocol.bytesToHex(tag.id ?: ByteArray(0))
        val techs = tag.techList?.joinToString(",") { it.substringAfterLast('.') }.orEmpty()
        val signature = "$uidHex|$techs"
        val now = System.currentTimeMillis()

        if (isReadingTag) return
        if (signature == lastTagSignature && (now - lastTagTimestampMs) < debounceWindowMs) {
            return
        }

        isReadingTag = true
        lastTagSignature = signature
        lastTagTimestampMs = now

        scope.launch {
            try {
                val result = readTagByTechnology(tag, uidHex, allowDevUidFallback)
                onCardRead(result)
            } finally {
                isReadingTag = false
            }
        }
    }

    private suspend fun readTagByTechnology(
        tag: Tag,
        uidHex: String,
        allowDevUidFallback: Boolean,
    ): CardReadResult {
        val techList = tag.techList?.toSet().orEmpty()
        val hasIsoDep = techList.contains(IsoDep::class.java.name)
        val hasNdef = techList.contains(Ndef::class.java.name)

        // 1. ISO-DEP transport (could be Android HCE virtual card or physical ISO-DEP / DESFire)
        if (hasIsoDep) {
            val hceResult = HceCardReader(tag).readCard()
            if (hceResult.success) return hceResult
            if (hceResult.formatHint == "IOException" || hceResult.formatHint == "TagLostException") {
                return hceResult
            }

            // If NDEF is also exposed on the tag, try NDEF before reporting ISO-DEP failure
            if (hasNdef) {
                val ndefResult = NdefCardReader(tag).readCard()
                if (ndefResult.success) return ndefResult
            }

            // Try physical ISO-DEP inspection for clearer ATS / applet diagnostics
            val isoResult = IsoDepCardReader(tag).readCard()
            return if (isoResult.success) isoResult else hceResult.copy(
                errorMessage = isoResult.errorMessage ?: hceResult.errorMessage,
                formatHint = isoResult.formatHint ?: hceResult.formatHint,
            )
        }

        // 2. Physical NDEF cards (NTAG213 / NTAG215 / NTAG216 / NFC Type 2)
        if (hasNdef) {
            val ndefResult = NdefCardReader(tag).readCard()
            if (ndefResult.success) return ndefResult

            // Never silently treat UID as strong authentication.
            // Only offer explicit RAW_UID fallback in non-production testing when NDEF is blank.
            if (allowDevUidFallback && uidHex.isNotBlank()) {
                return CardReadResult(
                    technology = "${ndefResult.technology} (Blank NDEF)",
                    credentialType = CredentialTypes.RAW_UID,
                    credential = uidHex,
                    success = true,
                    rawUidHex = uidHex,
                    formatHint = "DEV_RAW_UID_FALLBACK",
                    errorMessage = ndefResult.errorMessage,
                )
            }
            return ndefResult
        }

        // 3. Raw 13.56 MHz tag without NDEF or ISO-DEP applet (e.g. unformatted NfcA/NfcB/NfcV/MIFARE)
        val rawTech = when {
            techList.contains(NfcA::class.java.name) -> "NFC-A (No NDEF/ISO-DEP)"
            techList.contains(NfcB::class.java.name) -> "NFC-B (No NDEF/ISO-DEP)"
            techList.contains(NfcV::class.java.name) -> "NFC-V (No NDEF/ISO-DEP)"
            else -> techList.firstOrNull()?.substringAfterLast('.') ?: "Unsupported NFC"
        }

        if (allowDevUidFallback && uidHex.isNotBlank()) {
            return CardReadResult(
                technology = rawTech,
                credentialType = CredentialTypes.RAW_UID,
                credential = uidHex,
                success = true,
                rawUidHex = uidHex,
                formatHint = "DEV_RAW_UID_FALLBACK",
            )
        }

        return CardReadResult(
            technology = rawTech,
            credentialType = "UNSUPPORTED",
            credential = "",
            success = false,
            errorMessage = "Card technology ($rawTech) is not yet provisioned with a supported NDEF or ISO-DEP credential.",
            rawUidHex = uidHex.ifBlank { null },
        )
    }
}
