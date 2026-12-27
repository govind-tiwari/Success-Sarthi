package com.successsarthi.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CreditCardOff
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.GppBad
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.HistoryToggleOff
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.successsarthi.app.attendance.AttendanceOutcome
import com.successsarthi.app.attendance.AttendanceProcessResult
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private data class OutcomeVisual(
    val icon: ImageVector,
    val bg: Color,
    val fg: Color,
    val border: Color,
)

private fun outcomeVisual(outcome: AttendanceOutcome): OutcomeVisual = when (outcome) {
    AttendanceOutcome.MARKED -> OutcomeVisual(
        icon = Icons.Outlined.CheckCircle,
        bg = SarthiColors.SuccessBg,
        fg = SarthiColors.SuccessText,
        border = SarthiColors.SuccessText.copy(alpha = 0.25f),
    )
    AttendanceOutcome.ALREADY_MARKED -> OutcomeVisual(
        icon = Icons.Outlined.HistoryToggleOff,
        bg = SarthiColors.GoldSoft,
        fg = SarthiColors.GoldDark,
        border = SarthiColors.GoldDark.copy(alpha = 0.28f),
    )
    AttendanceOutcome.PENDING_SYNC -> OutcomeVisual(
        icon = Icons.Outlined.Sync,
        bg = SarthiColors.WarningBg,
        fg = SarthiColors.WarningText,
        border = SarthiColors.WarningText.copy(alpha = 0.28f),
    )
    AttendanceOutcome.UNKNOWN_CARD -> OutcomeVisual(
        icon = Icons.Outlined.HelpOutline,
        bg = SarthiColors.DangerBg,
        fg = SarthiColors.DangerText,
        border = SarthiColors.DangerText.copy(alpha = 0.25f),
    )
    AttendanceOutcome.INVALID_CARD -> OutcomeVisual(
        icon = Icons.Outlined.CreditCardOff,
        bg = SarthiColors.DangerBg,
        fg = SarthiColors.DangerText,
        border = SarthiColors.DangerText.copy(alpha = 0.25f),
    )
    AttendanceOutcome.READER_UNAUTHORIZED -> OutcomeVisual(
        icon = Icons.Outlined.GppBad,
        bg = SarthiColors.DangerBg,
        fg = SarthiColors.DangerText,
        border = SarthiColors.DangerText.copy(alpha = 0.25f),
    )
    AttendanceOutcome.CARD_REVOKED -> OutcomeVisual(
        icon = Icons.Outlined.Block,
        bg = SarthiColors.DangerBg,
        fg = SarthiColors.DangerText,
        border = SarthiColors.DangerText.copy(alpha = 0.25f),
    )
    AttendanceOutcome.NETWORK_ERROR -> OutcomeVisual(
        icon = Icons.Outlined.CloudOff,
        bg = SarthiColors.WarningBg,
        fg = SarthiColors.WarningText,
        border = SarthiColors.WarningText.copy(alpha = 0.25f),
    )
    AttendanceOutcome.UNSUPPORTED_CARD -> OutcomeVisual(
        icon = Icons.Outlined.ErrorOutline,
        bg = SarthiColors.SurfaceSubtle,
        fg = SarthiColors.InkMuted,
        border = SarthiColors.Border,
    )
}

@Composable
fun AttendanceResultCard(
    result: AttendanceProcessResult,
    modifier: Modifier = Modifier,
) {
    val visual = outcomeVisual(result.outcome)
    val timeText = SimpleDateFormat("hh:mm:ss a", Locale.US).format(Date(result.timestampMs))

    Surface(
        color = visual.bg,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, visual.border),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                    Icon(
                        imageVector = visual.icon,
                        contentDescription = result.title,
                        tint = visual.fg,
                        modifier = Modifier.size(26.dp),
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Column {
                        Text(
                            text = result.title,
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                            color = visual.fg,
                        )
                        if (!result.attendanceStatus.isNullOrBlank()) {
                            Text(
                                text = result.attendanceStatus.replace('_', ' '),
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = visual.fg.copy(alpha = 0.9f),
                            )
                        }
                    }
                }
                Text(
                    text = timeText,
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                    color = visual.fg.copy(alpha = 0.8f),
                )
            }

            if (!result.studentName.isNullOrBlank() || !result.studentLoginId.isNullOrBlank() || !result.dateKey.isNullOrBlank()) {
                Surface(
                    color = Color.White.copy(alpha = 0.72f),
                    shape = MaterialTheme.shapes.small,
                    border = BorderStroke(1.dp, visual.border.copy(alpha = 0.5f)),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            if (!result.studentName.isNullOrBlank()) {
                                Text(
                                    text = result.studentName,
                                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                                    color = SarthiColors.Navy,
                                )
                            }
                            val metaParts = buildList {
                                if (!result.studentLoginId.isNullOrBlank()) add("ID: ${result.studentLoginId}")
                                if (!result.className.isNullOrBlank()) add(result.className)
                                if (!result.dateKey.isNullOrBlank()) add("Date: ${result.dateKey}")
                            }
                            if (metaParts.isNotEmpty()) {
                                Text(
                                    text = metaParts.joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkMuted,
                                )
                            }
                        }
                        if (result.idempotentReplay) {
                            StatusPill("Replayed", SarthiColors.SurfaceSubtle, SarthiColors.InkMuted)
                        }
                    }
                }
            }

            Text(
                text = result.message,
                style = MaterialTheme.typography.bodySmall,
                color = SarthiColors.Ink,
            )

            Spacer(modifier = Modifier.height(2.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (result.technology.isNotBlank()) {
                    StatusPill(result.technology, Color.White.copy(alpha = 0.75f), SarthiColors.Navy)
                }
                if (result.credentialType.isNotBlank()) {
                    StatusPill(result.credentialType, Color.White.copy(alpha = 0.75f), SarthiColors.InkMuted)
                }
            }
        }
    }
}
