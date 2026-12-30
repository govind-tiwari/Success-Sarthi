package com.successsarthi.app.ui.screens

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
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Contactless
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.successsarthi.app.R
import com.successsarthi.app.nfc.hce.VirtualCardStateHolder
import com.successsarthi.app.nfc.reader.NfcHardwareStatus
import com.successsarthi.app.nfc.reader.NfcReaderManager
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import com.successsarthi.app.ui.components.leftEdgeSwipeBack
import com.successsarthi.app.ui.components.tiltAndGlowOnTouch

/**
 * Mode B — Virtual Student Card (HCE Emulation) Screen (PRD Section 6 & Section 11 Screen 4).
 *
 * Allows authenticated students (or staff in non-production UAT testing mode) to emulate
 * a virtual NFC card on a Motorola Edge 50 Neo / HCE-capable Android phone.
 */
@Composable
fun VirtualCardScreen(
    state: SarthiUiState,
    readerManager: NfcReaderManager,
    onBack: () -> Unit,
    onRefreshCard: () -> Unit,
    onToggleEnabled: (Boolean) -> Unit,
) {
    val runtime by VirtualCardStateHolder.state.collectAsStateWithLifecycle()
    val hceSupported = readerManager.isHceSupported()
    val nfcStatus = readerManager.getHardwareStatus()

    LaunchedEffect(Unit) {
        onRefreshCard()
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
                        IconButton(onClick = onBack, modifier = Modifier.testTag("virtual_card_back_button")) {
                            Icon(
                                Icons.AutoMirrored.Outlined.ArrowBack,
                                contentDescription = stringResource(R.string.cd_back),
                                tint = SarthiColors.Navy,
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Virtual Student Card",
                                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                                color = SarthiColors.Navy,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = "Digital Student Smart Card",
                                style = MaterialTheme.typography.labelSmall,
                                color = SarthiColors.InkSubtle,
                            )
                        }
                        IconButton(onClick = onRefreshCard, modifier = Modifier.testTag("virtual_card_refresh_button")) {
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
                .windowInsetsPadding(WindowInsets.navigationBars),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (!state.statusMessage.isNullOrBlank()) {
                item { InlineNoticeBanner(state.statusMessage, isSuccess = true) }
            }
            if (!state.errorMessage.isNullOrBlank()) {
                item { InlineNoticeBanner(state.errorMessage, isError = true) }
            }
            if (!hceSupported || nfcStatus != NfcHardwareStatus.AVAILABLE_ENABLED) {
                item {
                    InlineNoticeBanner(
                        message = when {
                            !hceSupported -> "This phone does not support tap-to-scan virtual ID cards."
                            nfcStatus == NfcHardwareStatus.AVAILABLE_DISABLED -> "NFC is turned off. Enable NFC in device settings to tap this phone."
                            else -> "NFC hardware unavailable."
                        },
                        isError = true,
                    )
                }
            }

            // Virtual ID Card Hero
            item {
                Surface(
                    color = SarthiColors.Navy,
                    shape = MaterialTheme.shapes.large,
                    modifier = Modifier.tiltAndGlowOnTouch(
                        maxTiltDegrees = 8f,
                        glowColor = SarthiColors.Gold.copy(alpha = 0.36f),
                    ),
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            StatusPill(
                                text = when {
                                    runtime.isRevoked -> "Card Revoked"
                                    runtime.isEnabled -> "Emulation Active"
                                    else -> "Emulation Paused"
                                },
                                containerColor = when {
                                    runtime.isRevoked -> SarthiColors.DangerBg
                                    runtime.isEnabled -> SarthiColors.SuccessBg
                                    else -> Color.White.copy(alpha = 0.2f)
                                },
                                contentColor = when {
                                    runtime.isRevoked -> SarthiColors.DangerText
                                    runtime.isEnabled -> SarthiColors.SuccessText
                                    else -> Color.White
                                },
                            )
                            if (runtime.isDevTestCard) {
                                StatusPill("TEST CARD", SarthiColors.GoldSoft, SarthiColors.GoldDark)
                            }
                        }

                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .size(54.dp)
                                    .background(
                                        color = if (runtime.isEnabled) SarthiColors.Gold else Color.White.copy(alpha = 0.16f),
                                        shape = CircleShape,
                                    ),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Outlined.Contactless,
                                    contentDescription = stringResource(R.string.cd_virtual_card_icon),
                                    tint = if (runtime.isEnabled) SarthiColors.Navy else Color.White,
                                    modifier = Modifier.size(28.dp),
                                )
                            }
                            Spacer(modifier = Modifier.width(14.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = runtime.studentName.ifBlank { "No Card Loaded" },
                                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                                    color = Color.White,
                                )
                                Text(
                                    text = runtime.className.ifBlank { "Tap refresh to fetch credential" },
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Color.White.copy(alpha = 0.85f),
                                )
                            }
                        }

                        HorizontalDivider(color = Color.White.copy(alpha = 0.16f))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column {
                                Text("Card Group", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.65f))
                                Text(
                                    runtime.aidHex,
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = Color.White,
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text("Card Status", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.65f))
                                Text(
                                    runtime.cardStatus.uppercase(),
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.Gold,
                                )
                            }
                        }
                    }
                }
            }

            // Enable / Disable Toggle
            item {
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(16.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Enable Virtual Card", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                            Text(
                                text = "When enabled, hold the back of this unlocked phone to the reader phone (NFC antenna near top/back).",
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkMuted,
                            )
                        }
                        Spacer(modifier = Modifier.width(10.dp))
                        Switch(
                            checked = runtime.isEnabled,
                            enabled = runtime.isAuthenticated && !runtime.isRevoked && runtime.credential.isNotBlank(),
                            onCheckedChange = onToggleEnabled,
                            modifier = Modifier.testTag("virtual_card_toggle"),
                        )
                    }
                }
            }

            // Security / Tap Instructions
            item {
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Outlined.Shield, contentDescription = null, tint = SarthiColors.Navy, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("How to Use Your Virtual Card", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                        }
                        Text(
                            "1. Open the Smart Card Scanner on the teacher or gate phone.\n" +
                                "2. Turn on Virtual Card here (keep screen unlocked).\n" +
                                "3. Hold the back of your phone near the scanner phone until attendance is marked.",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkMuted,
                        )
                        Text(
                            "Privacy note: Only your encrypted card pass is shared over tap — never passwords or personal details.",
                            style = MaterialTheme.typography.labelSmall,
                            color = SarthiColors.InkSubtle,
                        )
                    }
                }
            }

            // Recent Card Scans
            item {
                Text(
                    "Recent Card Scans (${runtime.apduLog.size})",
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                )
            }
            if (runtime.apduLog.isEmpty()) {
                item {
                    EmptyStateCard(
                        icon = Icons.Outlined.Contactless,
                        title = "No Scans Yet",
                        message = "Tap activity appears here whenever your phone is scanned at the gate.",
                    )
                }
            } else {
                items(runtime.apduLog) { entry ->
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
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    "${entry.direction} · ${entry.commandLabel}",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = SarthiColors.Ink,
                                )
                                Text(
                                    "${entry.time} · ${entry.hex}",
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                )
                            }
                            StatusPill(
                                text = entry.statusWord,
                                containerColor = if (entry.statusWord == "9000") SarthiColors.SuccessBg else SarthiColors.WarningBg,
                                contentColor = if (entry.statusWord == "9000") SarthiColors.SuccessText else SarthiColors.WarningText,
                            )
                        }
                    }
                }
            }
        }
    }
}
