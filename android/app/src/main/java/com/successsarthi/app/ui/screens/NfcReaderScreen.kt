package com.successsarthi.app.ui.screens

import android.app.Activity
import android.content.Intent
import android.provider.Settings
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Contactless
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.VolumeOff
import androidx.compose.material.icons.outlined.VolumeUp
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.successsarthi.app.R
import com.successsarthi.app.data.model.Permissions
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.models.CredentialTypes
import com.successsarthi.app.nfc.protocol.ApduProtocol
import com.successsarthi.app.nfc.reader.NfcHardwareStatus
import com.successsarthi.app.nfc.reader.NfcReaderManager
import com.successsarthi.app.ui.components.AttendanceResultCard
import com.successsarthi.app.ui.components.leftEdgeSwipeBack
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.OfflineNoticeBanner
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.rememberSarthiViewModel
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors

/**
 * Mode A — Dedicated NFC Reader Mode Screen (PRD Section 5 & Section 11 Screen 3).
 *
 * Activates NfcAdapter.enableReaderMode() strictly while this screen is active & resumed,
 * and stops scanning immediately when paused or closed.
 */
@Composable
fun NfcReaderScreen(
    state: SarthiUiState,
    readerManager: NfcReaderManager,
    onBack: () -> Unit,
    onRefreshConfig: () -> Unit,
    onSelectReader: (String) -> Unit,
    onSelectSession: (String) -> Unit,
    onToggleOfflineQueue: (Boolean) -> Unit,
    onToggleVoiceAlerts: () -> Unit = {},
    onTestVoiceAlert: () -> Unit = {},
    onCardRead: (CardReadResult) -> Unit,
    onSyncPendingQueue: () -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val lifecycleOwner = LocalLifecycleOwner.current
    val vm = rememberSarthiViewModel()

    var nfcStatus by remember { mutableStateOf(readerManager.getHardwareStatus()) }
    var readerActive by remember { mutableStateOf(false) }
    var showDiagnostics by remember { mutableStateOf(false) }
    var manualCredential by remember { mutableStateOf("") }
    var manualCredType by remember { mutableStateOf(CredentialTypes.RAW_UID) }

    val allowDevUidFallback = !state.envConfig.isProduction
    val selectedReader = state.availableReaders.find { it.id == state.selectedReaderId }
        ?: state.availableReaders.firstOrNull()
    val selectedSession = state.availableSessions.find { it.id == state.selectedSessionId }
        ?: state.availableSessions.firstOrNull()

    LaunchedEffect(Unit) {
        vm?.ensureConnectivityObserver(context.applicationContext)
        onRefreshConfig()
    }

    // Lifecycle-scoped Reader Mode activation (PRD 5.1)
    DisposableEffect(lifecycleOwner, activity, allowDevUidFallback) {
        fun startIfPossible() {
            nfcStatus = readerManager.getHardwareStatus()
            readerActive = if (activity != null && nfcStatus == NfcHardwareStatus.AVAILABLE_ENABLED) {
                readerManager.startReaderMode(
                    activity = activity,
                    allowDevUidFallback = allowDevUidFallback,
                    onCardRead = onCardRead,
                )
            } else {
                false
            }
        }

        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> startIfPossible()
                Lifecycle.Event.ON_PAUSE, Lifecycle.Event.ON_STOP -> {
                    if (activity != null) readerManager.stopReaderMode(activity)
                    readerActive = false
                }
                else -> Unit
            }
        }

        lifecycleOwner.lifecycle.addObserver(observer)
        if (lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
            startIfPossible()
        }

        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            if (activity != null) readerManager.stopReaderMode(activity)
            readerActive = false
        }
    }

    Scaffold(
        modifier = Modifier.leftEdgeSwipeBack(onBack = onBack),
        containerColor = SarthiColors.Canvas,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            Surface(color = SarthiColors.SurfaceWhite, shadowElevation = 1.dp) {
                Column(modifier = Modifier.windowInsetsPadding(WindowInsets.statusBars)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 4.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        IconButton(onClick = onBack, modifier = Modifier.testTag("reader_back_button")) {
                            Icon(
                                Icons.AutoMirrored.Outlined.ArrowBack,
                                contentDescription = stringResource(R.string.cd_back),
                                tint = SarthiColors.Navy,
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "NFC Reader Mode",
                                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                                color = SarthiColors.Navy,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = selectedReader?.name ?: "No reader selected",
                                style = MaterialTheme.typography.labelSmall,
                                color = SarthiColors.InkSubtle,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        IconButton(onClick = onRefreshConfig, modifier = Modifier.testTag("reader_refresh_button")) {
                            Icon(
                                Icons.Outlined.Refresh,
                                contentDescription = stringResource(R.string.cd_refresh),
                                tint = SarthiColors.Navy,
                            )
                        }
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .imePadding(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                OfflineNoticeBanner(
                    visible = state.offlineBannerVisible,
                    onDismiss = { vm?.dismissOfflineBanner() },
                )
            }
            if (!state.statusMessage.isNullOrBlank()) {
                item { InlineNoticeBanner(state.statusMessage, isSuccess = true) }
            }
            if (!state.errorMessage.isNullOrBlank()) {
                item { InlineNoticeBanner(state.errorMessage, isError = true) }
            }

            // Live Scanning Hero Card
            item {
                ScanningStatusCard(
                    nfcStatus = nfcStatus,
                    readerActive = readerActive,
                    isProcessing = state.nfcProcessingTap,
                    readerApproved = selectedReader?.approved == true,
                    readerName = selectedReader?.name ?: "Unregistered",
                    readerCode = selectedReader?.deviceCode ?: "-",
                    onOpenNfcSettings = {
                        context.startActivity(Intent(Settings.ACTION_NFC_SETTINGS))
                    },
                )
            }

            // Voice Announcement Controls
            item {
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(
                            imageVector = if (state.voiceAlertsEnabled) Icons.Outlined.VolumeUp else Icons.Outlined.VolumeOff,
                            contentDescription = null,
                            tint = if (state.voiceAlertsEnabled) SarthiColors.SuccessText else SarthiColors.InkSubtle,
                            modifier = Modifier.size(20.dp),
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (state.voiceAlertsEnabled) "Voice Announcements On" else "Voice Muted",
                                style = MaterialTheme.typography.labelLarge,
                                color = SarthiColors.Navy,
                            )
                            Text(
                                text = "Speaks greeting, name, status & denied buzzer",
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkSubtle,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        OutlinedButton(
                            onClick = onTestVoiceAlert,
                            modifier = Modifier.heightIn(min = 48.dp),
                        ) {
                            Text("Test")
                        }
                        Switch(
                            checked = state.voiceAlertsEnabled,
                            onCheckedChange = { onToggleVoiceAlerts() },
                        )
                    }
                }
            }

            // Latest Attendance Result (PRD Screen 5)
            state.lastAttendanceResult?.let { latest ->
                item {
                    AttendanceResultCard(result = latest)
                }
            }

            // Offline Queue Card
            if (state.pendingOfflineTapsCount > 0 || state.offlineQueueEnabled) {
                item {
                    Surface(
                        color = SarthiColors.SurfaceWhite,
                        shape = MaterialTheme.shapes.medium,
                        border = BorderStroke(1.dp, SarthiColors.Border),
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                    Icon(Icons.Outlined.WifiOff, contentDescription = null, tint = SarthiColors.Navy, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Column {
                                        Text("Offline Pending Queue", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                                        Text(
                                            "${state.pendingOfflineTapsCount} scan(s) waiting to sync with school server",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = SarthiColors.InkSubtle,
                                        )
                                    }
                                }
                                Switch(
                                    checked = state.offlineQueueEnabled,
                                    onCheckedChange = onToggleOfflineQueue,
                                )
                            }
                            if (state.pendingOfflineTapsCount > 0) {
                                OutlinedButton(
                                    onClick = onSyncPendingQueue,
                                    enabled = !state.isSyncingOffline,
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("sync_offline_button"),
                                ) {
                                    if (state.isSyncingOffline) {
                                        CircularProgressIndicator(
                                            strokeWidth = 2.dp,
                                            color = SarthiColors.Navy,
                                            modifier = Modifier.size(18.dp),
                                        )
                                        Spacer(modifier = Modifier.width(8.dp))
                                        Text("Syncing...")
                                    } else {
                                        Icon(Icons.Outlined.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Text("Sync Pending Events (${state.pendingOfflineTapsCount})")
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Reader & Session Selection
            item {
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Column(
                        modifier = Modifier.padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Text("Authorized Reader", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                        val canManageReaders = Permissions.canWriteCollection(
                            state.staffSession?.role,
                            state.staffSession?.approvalStatus,
                            "readers",
                        )
                        if (state.availableReaders.isEmpty()) {
                            Text(
                                "No scanner profiles loaded. Register this phone as an approved reader or refresh settings.",
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkSubtle,
                            )
                            if (canManageReaders) {
                                Button(
                                    onClick = { vm?.registerCurrentPhoneAsReader(context) },
                                    enabled = "reader_save" !in state.busyKeys,
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = SarthiColors.Navy,
                                        contentColor = Color.White,
                                    ),
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("reader_screen_use_phone_button"),
                                ) {
                                    Icon(Icons.Outlined.PhoneAndroid, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("Use This Phone as Reader", fontWeight = FontWeight.SemiBold)
                                }
                            }
                        } else {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(state.availableReaders, key = { it.id }) { reader ->
                                    FilterChip(
                                        selected = reader.id == selectedReader?.id,
                                        onClick = { onSelectReader(reader.id) },
                                        label = {
                                            Text(
                                                "${reader.name} ${if (reader.approved) "✓" else "⛔"}",
                                                maxLines = 1,
                                            )
                                        },
                                        colors = FilterChipDefaults.filterChipColors(
                                            selectedContainerColor = if (reader.approved) SarthiColors.Navy else SarthiColors.DangerText,
                                            selectedLabelColor = Color.White,
                                        ),
                                    )
                                }
                            }
                            if (selectedReader != null && !selectedReader.approved) {
                                Text(
                                    text = "This handset is not approved by Admin. Select an approved reader (✓) above or register this phone.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = SarthiColors.DangerText,
                                )
                            }
                            if (canManageReaders && state.availableReaders.none { it.kind == "android-phone" && it.approved }) {
                                OutlinedButton(
                                    onClick = { vm?.registerCurrentPhoneAsReader(context) },
                                    enabled = "reader_save" !in state.busyKeys,
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                ) {
                                    Icon(Icons.Outlined.PhoneAndroid, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("Use This Phone as Reader")
                                }
                            }
                        }

                        HorizontalDivider(color = SarthiColors.Border)
                        Text("Attendance Session", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                        if (state.availableSessions.isEmpty()) {
                            Text(
                                "Using default morning gate session.",
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkSubtle,
                            )
                        } else {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(state.availableSessions, key = { it.id }) { session ->
                                    FilterChip(
                                        selected = session.id == selectedSession?.id,
                                        onClick = { onSelectSession(session.id) },
                                        label = { Text(session.label, maxLines = 1) },
                                        colors = FilterChipDefaults.filterChipColors(
                                            selectedContainerColor = SarthiColors.GoldDark,
                                            selectedLabelColor = Color.White,
                                        ),
                                    )
                                }
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.Start,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            TextButton(onClick = { showDiagnostics = !showDiagnostics }) {
                                Text(if (showDiagnostics) "Hide Manual Entry" else "Manual Card Number Check")
                            }
                        }
                    }
                }
            }

            // Collapsible Diagnostic / Manual Credential Test
            if (showDiagnostics) {
                item {
                    Surface(
                        color = SarthiColors.SurfaceWhite,
                        shape = MaterialTheme.shapes.medium,
                        border = BorderStroke(1.dp, SarthiColors.Border),
                    ) {
                        Column(
                            modifier = Modifier.padding(14.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text(
                                "Manual Card Check-In",
                                style = MaterialTheme.typography.titleSmall,
                                color = SarthiColors.Navy,
                            )
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(listOf(CredentialTypes.RAW_UID, CredentialTypes.NDEF, CredentialTypes.PHYSICAL_ISO_DEP)) { type ->
                                    FilterChip(
                                        selected = manualCredType == type,
                                        onClick = { manualCredType = type },
                                        label = {
                                            Text(
                                                when (type) {
                                                    CredentialTypes.RAW_UID -> "Card Serial"
                                                    CredentialTypes.NDEF -> "Smart Tag"
                                                    else -> "ID Card Chip"
                                                }
                                            )
                                        },
                                    )
                                }
                            }
                            OutlinedTextField(
                                value = manualCredential,
                                onValueChange = { manualCredential = it },
                                label = { Text("Card Number / Code") },
                                singleLine = true,
                                textStyle = MaterialTheme.typography.bodyLarge.copy(fontFamily = JetBrainsMonoFont),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Button(
                                onClick = {
                                    onCardRead(
                                        CardReadResult(
                                            technology = "DIAGNOSTIC / $manualCredType",
                                            credentialType = manualCredType,
                                            credential = manualCredential.trim(),
                                            success = manualCredential.trim().isNotBlank(),
                                            errorMessage = if (manualCredential.isBlank()) "Enter a card number or code." else null,
                                        )
                                    )
                                },
                                enabled = !state.nfcProcessingTap && manualCredential.trim().isNotBlank(),
                                colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("diagnostic_tap_button"),
                            ) {
                                if (state.nfcProcessingTap) {
                                    CircularProgressIndicator(
                                        strokeWidth = 2.dp,
                                        color = Color.White,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("Processing...")
                                } else {
                                    Text("Verify Card & Mark Attendance")
                                }
                            }
                        }
                    }
                }
            }

            // Recent Scan History (from AttendanceProcessor)
            item {
                Text(
                    "Scan History (${state.nfcScanHistory.size})",
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                )
            }

            if (state.nfcScanHistory.isEmpty()) {
                item {
                    EmptyStateCard(
                        icon = Icons.Outlined.Nfc,
                        title = "Ready to Scan",
                        message = "Hold a student smart card or virtual ID phone against the back of this device.",
                    )
                }
            } else {
                items(
                    items = state.nfcScanHistory.take(20),
                    key = { it.clientEventId.ifBlank { "${it.timestampMs}_${it.credentialPreview}" } },
                ) { item ->
                    Surface(
                        color = SarthiColors.SurfaceWhite,
                        shape = MaterialTheme.shapes.medium,
                        border = BorderStroke(1.dp, SarthiColors.Border),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(12.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                Text(
                                    text = item.studentName ?: item.title,
                                    style = MaterialTheme.typography.labelLarge,
                                    color = SarthiColors.Ink,
                                )
                                if (item.message.isNotBlank()) {
                                    Text(
                                        text = item.message,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkMuted,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                Text(
                                    text = "${item.technology} · ${item.credentialType}",
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                )
                            }
                            StatusPill(
                                text = item.attendanceStatus ?: item.outcome.label,
                                containerColor = when (item.outcome) {
                                    com.successsarthi.app.attendance.AttendanceOutcome.MARKED -> SarthiColors.SuccessBg
                                    com.successsarthi.app.attendance.AttendanceOutcome.ALREADY_MARKED,
                                    com.successsarthi.app.attendance.AttendanceOutcome.PENDING_SYNC -> SarthiColors.WarningBg
                                    else -> SarthiColors.DangerBg
                                },
                                contentColor = when (item.outcome) {
                                    com.successsarthi.app.attendance.AttendanceOutcome.MARKED -> SarthiColors.SuccessText
                                    com.successsarthi.app.attendance.AttendanceOutcome.ALREADY_MARKED,
                                    com.successsarthi.app.attendance.AttendanceOutcome.PENDING_SYNC -> SarthiColors.WarningText
                                    else -> SarthiColors.DangerText
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ScanningStatusCard(
    nfcStatus: NfcHardwareStatus,
    readerActive: Boolean,
    isProcessing: Boolean,
    readerApproved: Boolean,
    readerName: String,
    readerCode: String,
    onOpenNfcSettings: () -> Unit,
) {
    val context = LocalContext.current
    val animationsEnabled = remember(context) {
        runCatching {
            Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
        }.getOrDefault(true)
    }
    val pulseScale = if (animationsEnabled && readerActive && !isProcessing) {
        val pulseTransition = rememberInfiniteTransition(label = "nfc_pulse")
        val animated by pulseTransition.animateFloat(
            initialValue = 1f,
            targetValue = 1.14f,
            animationSpec = infiniteRepeatable(tween(900), RepeatMode.Reverse),
            label = "pulse_scale",
        )
        animated
    } else {
        1f
    }

    Surface(
        color = SarthiColors.Navy,
        shape = MaterialTheme.shapes.large,
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                StatusPill(
                    text = if (readerApproved) "Reader Approved" else "Reader Unauthorized",
                    containerColor = if (readerApproved) SarthiColors.SuccessBg else SarthiColors.DangerBg,
                    contentColor = if (readerApproved) SarthiColors.SuccessText else SarthiColors.DangerText,
                )
                Text(
                    text = readerCode,
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                    color = Color.White.copy(alpha = 0.78f),
                )
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .scale(if (readerActive && !isProcessing) pulseScale else 1f)
                        .background(
                            color = if (readerActive) SarthiColors.Gold else Color.White.copy(alpha = 0.16f),
                            shape = CircleShape,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    if (isProcessing) {
                        CircularProgressIndicator(
                            color = SarthiColors.Navy,
                            strokeWidth = 2.5.dp,
                            modifier = Modifier.size(24.dp),
                        )
                    } else {
                        Icon(
                            imageVector = Icons.Outlined.Contactless,
                            contentDescription = stringResource(R.string.cd_nfc_scanner_icon),
                            tint = if (readerActive) SarthiColors.Navy else Color.White,
                            modifier = Modifier.size(28.dp),
                        )
                    }
                }
                Spacer(modifier = Modifier.width(14.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = when {
                            isProcessing -> "Checking card with school server…"
                            readerActive -> "Scanning Active"
                            nfcStatus == NfcHardwareStatus.AVAILABLE_DISABLED -> "NFC Is Turned Off"
                            nfcStatus == NfcHardwareStatus.UNAVAILABLE -> "No NFC Hardware"
                            else -> "Scanner Paused"
                        },
                        style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                        color = Color.White,
                    )
                    Text(
                        text = when {
                            readerActive -> "Hold a registered student smart card near the back of this phone."
                            nfcStatus == NfcHardwareStatus.AVAILABLE_DISABLED -> "Enable NFC in device settings to scan cards."
                            nfcStatus == NfcHardwareStatus.UNAVAILABLE -> "Use Manual Card Number Check below to record attendance."
                            else -> "Reader: $readerName"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.White.copy(alpha = 0.82f),
                    )
                }
            }

            if (nfcStatus == NfcHardwareStatus.AVAILABLE_DISABLED) {
                OutlinedButton(
                    onClick = onOpenNfcSettings,
                    border = BorderStroke(1.dp, SarthiColors.Gold),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) {
                    Icon(Icons.Outlined.Settings, contentDescription = null, tint = SarthiColors.Gold, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Open NFC Settings", color = SarthiColors.Gold)
                }
            }
        }
    }
}
