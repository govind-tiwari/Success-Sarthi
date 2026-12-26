package com.successsarthi.app.nfc.hce

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class ApduLogEntry(
    val time: String,
    val direction: String,
    val commandLabel: String,
    val hex: String,
    val statusWord: String,
)

data class VirtualCardRuntimeState(
    val isEnabled: Boolean = false,
    val isAuthenticated: Boolean = false,
    val isRevoked: Boolean = false,
    val isDevTestCard: Boolean = false,
    val aidHex: String = "F0394148148100",
    val credential: String = "",
    val studentName: String = "",
    val className: String = "",
    val cardStatus: String = "disabled",
    val apduLog: List<ApduLogEntry> = emptyList(),
)

/**
 * Shared in-process state read by HostApduService (VirtualCardService) and VirtualCardScreen.
 * Ensures HCE only responds with a credential when explicitly enabled for an authenticated,
 * non-revoked user.
 */
object VirtualCardStateHolder {
    private val _state = MutableStateFlow(VirtualCardRuntimeState())
    val state: StateFlow<VirtualCardRuntimeState> = _state.asStateFlow()

    fun configureCard(
        isAuthenticated: Boolean,
        isRevoked: Boolean,
        isDevTestCard: Boolean,
        aidHex: String,
        credential: String,
        studentName: String,
        className: String,
        cardStatus: String,
        autoEnable: Boolean = false,
    ) {
        _state.update { current ->
            val canEnable = isAuthenticated && !isRevoked && credential.isNotBlank()
            current.copy(
                isAuthenticated = isAuthenticated,
                isRevoked = isRevoked,
                isDevTestCard = isDevTestCard,
                aidHex = aidHex.uppercase(),
                credential = if (isRevoked) "" else credential,
                studentName = studentName,
                className = className,
                cardStatus = cardStatus,
                isEnabled = if (canEnable) (autoEnable || current.isEnabled) else false,
            )
        }
    }

    fun setEnabled(enabled: Boolean) {
        _state.update { current ->
            val allowed = current.isAuthenticated && !current.isRevoked && current.credential.isNotBlank()
            current.copy(isEnabled = enabled && allowed)
        }
    }

    fun clearOnSignOut() {
        _state.value = VirtualCardRuntimeState()
    }

    fun appendLog(direction: String, commandLabel: String, hex: String, statusWord: String) {
        val ts = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
        val entry = ApduLogEntry(ts, direction, commandLabel, hex, statusWord)
        _state.update { current ->
            current.copy(apduLog = (listOf(entry) + current.apduLog).take(25))
        }
    }
}
