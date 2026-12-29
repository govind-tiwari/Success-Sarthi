package com.successsarthi.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CreditCardOff
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.GppBad
import androidx.compose.material.icons.outlined.HelpOutline
import androidx.compose.material.icons.outlined.HistoryToggleOff
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.attendance.AttendanceOutcome
import com.successsarthi.app.attendance.AttendanceProcessResult
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private data class OutcomeVisual(
    val icon: ImageVector,
    val bannerBg: Color,
    val softBg: Color,
    val fg: Color,
    val border: Color,
    val badgeText: String,
)

private fun outcomeVisual(result: AttendanceProcessResult): OutcomeVisual = when (result.outcome) {
    AttendanceOutcome.MARKED -> when (result.attendanceStatus?.uppercase(Locale.US)) {
        "TAP_OUT" -> OutcomeVisual(
            icon = Icons.Outlined.CheckCircle,
            bannerBg = SarthiColors.InfoText,
            softBg = SarthiColors.InfoBg,
            fg = SarthiColors.InfoText,
            border = SarthiColors.InfoText.copy(alpha = 0.25f),
            badgeText = "TAPPED OUT",
        )
        "LATE" -> OutcomeVisual(
            icon = Icons.Outlined.Schedule,
            bannerBg = SarthiColors.WarningText,
            softBg = SarthiColors.WarningBg,
            fg = SarthiColors.WarningText,
            border = SarthiColors.WarningText.copy(alpha = 0.28f),
            badgeText = "PRESENT · LATE",
        )
        else -> OutcomeVisual(
            icon = Icons.Outlined.CheckCircle,
            bannerBg = SarthiColors.SuccessText,
            softBg = SarthiColors.SuccessBg,
            fg = SarthiColors.SuccessText,
            border = SarthiColors.SuccessText.copy(alpha = 0.28f),
            badgeText = "PRESENT",
        )
    }
    AttendanceOutcome.ALREADY_MARKED -> OutcomeVisual(
        icon = Icons.Outlined.HistoryToggleOff,
        bannerBg = SarthiColors.GoldDark,
        softBg = SarthiColors.GoldSoft,
        fg = SarthiColors.GoldDark,
        border = SarthiColors.GoldDark.copy(alpha = 0.30f),
        badgeText = "ALREADY TAPPED IN",
    )
    AttendanceOutcome.PENDING_SYNC -> OutcomeVisual(
        icon = Icons.Outlined.Sync,
        bannerBg = SarthiColors.WarningText,
        softBg = SarthiColors.WarningBg,
        fg = SarthiColors.WarningText,
        border = SarthiColors.WarningText.copy(alpha = 0.28f),
        badgeText = "PENDING SYNC",
    )
    AttendanceOutcome.UNKNOWN_CARD -> OutcomeVisual(
        icon = Icons.Outlined.HelpOutline,
        bannerBg = SarthiColors.DangerText,
        softBg = SarthiColors.DangerBg,
        fg = SarthiColors.DangerText,
        border = SarthiColors.DangerText.copy(alpha = 0.25f),
        badgeText = "UNKNOWN CARD",
    )
    AttendanceOutcome.INVALID_CARD -> OutcomeVisual(
        icon = Icons.Outlined.CreditCardOff,
        bannerBg = SarthiColors.DangerText,
        softBg = SarthiColors.DangerBg,
        fg = SarthiColors.DangerText,
        border = SarthiColors.DangerText.copy(alpha = 0.25f),
        badgeText = "INVALID CARD",
    )
    AttendanceOutcome.READER_UNAUTHORIZED -> OutcomeVisual(
        icon = Icons.Outlined.GppBad,
        bannerBg = SarthiColors.DangerText,
        softBg = SarthiColors.DangerBg,
        fg = SarthiColors.DangerText,
        border = SarthiColors.DangerText.copy(alpha = 0.25f),
        badgeText = "UNAUTHORIZED",
    )
    AttendanceOutcome.CARD_REVOKED -> OutcomeVisual(
        icon = Icons.Outlined.Block,
        bannerBg = SarthiColors.DangerText,
        softBg = SarthiColors.DangerBg,
        fg = SarthiColors.DangerText,
        border = SarthiColors.DangerText.copy(alpha = 0.25f),
        badgeText = "CARD REVOKED",
    )
    AttendanceOutcome.NETWORK_ERROR -> OutcomeVisual(
        icon = Icons.Outlined.CloudOff,
        bannerBg = SarthiColors.WarningText,
        softBg = SarthiColors.WarningBg,
        fg = SarthiColors.WarningText,
        border = SarthiColors.WarningText.copy(alpha = 0.25f),
        badgeText = "NETWORK ERROR",
    )
    AttendanceOutcome.UNSUPPORTED_CARD -> OutcomeVisual(
        icon = Icons.Outlined.ErrorOutline,
        bannerBg = SarthiColors.InkMuted,
        softBg = SarthiColors.SurfaceSubtle,
        fg = SarthiColors.InkMuted,
        border = SarthiColors.Border,
        badgeText = "UNSUPPORTED",
    )
}

private fun formatPopupDate(timestampMs: Long, fallbackDateKey: String?): String {
    return try {
        val df = SimpleDateFormat("dd MMM yyyy", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("Asia/Kolkata")
        }
        df.format(Date(timestampMs))
    } catch (_: Exception) {
        fallbackDateKey.orEmpty()
    }
}

private fun formatPopupTime(timestampMs: Long): String {
    return try {
        val df = SimpleDateFormat("hh:mm a", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("Asia/Kolkata")
        }
        df.format(Date(timestampMs))
    } catch (_: Exception) {
        ""
    }
}

@Composable
fun AttendanceResultCard(
    result: AttendanceProcessResult,
    modifier: Modifier = Modifier,
) {
    val visual = outcomeVisual(result)
    val isStudentIdentityCard = (result.outcome == AttendanceOutcome.MARKED || result.outcome == AttendanceOutcome.ALREADY_MARKED) &&
        (!result.studentName.isNullOrBlank() || !result.studentLoginId.isNullOrBlank())

    if (isStudentIdentityCard) {
        val dateText = formatPopupDate(result.timestampMs, result.dateKey)
        val timeText = formatPopupTime(result.timestampMs)
        val timeLabel = when {
            result.outcome == AttendanceOutcome.ALREADY_MARKED -> "Tapped In At"
            result.attendanceStatus.equals("TAP_OUT", ignoreCase = true) -> "Tap-Out Time"
            else -> "Tap-In Time"
        }

        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.5.dp, visual.border),
            modifier = modifier.fillMaxWidth(),
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                // Status header banner
                Surface(color = visual.bannerBg, modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        Icon(
                            imageVector = visual.icon,
                            contentDescription = visual.badgeText,
                            tint = Color.White,
                            modifier = Modifier.size(22.dp),
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = visual.badgeText,
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.ExtraBold),
                            color = Color.White,
                        )
                    }
                }

                // ID Card Body: Passport Photo (or empty placeholder) + Details
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.5.dp, visual.border),
                        color = SarthiColors.SurfaceSubtle,
                        modifier = Modifier
                            .width(82.dp)
                            .aspectRatio(3f / 4f),
                    ) {
                        if (!result.studentPhotoUrl.isNullOrBlank()) {
                            SmartSchoolImage(
                                url = result.studentPhotoUrl,
                                contentDescription = result.studentName ?: "Student photo",
                                modifier = Modifier.fillMaxSize(),
                            ) {
                                EmptyIdPhotoPlaceholder()
                            }
                        } else {
                            EmptyIdPhotoPlaceholder()
                        }
                    }

                    Column(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(
                            text = result.studentName ?: "Student",
                            style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                            color = SarthiColors.Navy,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        if (!result.studentLoginId.isNullOrBlank()) {
                            Text(
                                text = "ID: ${result.studentLoginId}",
                                style = MaterialTheme.typography.labelLarge.copy(
                                    fontFamily = JetBrainsMonoFont,
                                    fontWeight = FontWeight.SemiBold,
                                ),
                                color = SarthiColors.InkMuted,
                            )
                        }
                        if (!result.className.isNullOrBlank()) {
                            StatusPill(
                                text = "Class ${result.className}",
                                containerColor = SarthiColors.Navy.copy(alpha = 0.08f),
                                contentColor = SarthiColors.Navy,
                            )
                        }
                    }
                }

                HorizontalDivider(color = SarthiColors.Border)

                // Date & Time footer
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(visual.softBg)
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column {
                        Text(
                            text = "Date",
                            style = MaterialTheme.typography.labelSmall,
                            color = visual.fg.copy(alpha = 0.8f),
                        )
                        Text(
                            text = dateText,
                            style = MaterialTheme.typography.titleSmall.copy(
                                fontFamily = JetBrainsMonoFont,
                                fontWeight = FontWeight.Bold,
                            ),
                            color = SarthiColors.Navy,
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = timeLabel,
                            style = MaterialTheme.typography.labelSmall,
                            color = visual.fg.copy(alpha = 0.8f),
                        )
                        Text(
                            text = timeText,
                            style = MaterialTheme.typography.titleSmall.copy(
                                fontFamily = JetBrainsMonoFont,
                                fontWeight = FontWeight.Bold,
                            ),
                            color = visual.fg,
                        )
                    }
                }
            }
        }
        return
    }

    // Error / Non-student outcome card
    val timeText = formatPopupTime(result.timestampMs)
    Surface(
        color = visual.softBg,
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
                    Text(
                        text = result.title,
                        style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                        color = visual.fg,
                    )
                }
                Text(
                    text = timeText,
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                    color = visual.fg.copy(alpha = 0.8f),
                )
            }
            Text(
                text = result.message,
                style = MaterialTheme.typography.bodySmall,
                color = SarthiColors.Ink,
            )
            Spacer(modifier = Modifier.height(2.dp))
            StatusPill(visual.badgeText, Color.White.copy(alpha = 0.8f), visual.fg)
        }
    }
}

@Composable
private fun EmptyIdPhotoPlaceholder() {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(SarthiColors.SurfaceSubtle),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Icon(
                imageVector = Icons.Outlined.Person,
                contentDescription = "No student photo",
                tint = SarthiColors.InkSubtle,
                modifier = Modifier.size(34.dp),
            )
            Text(
                text = "No Photo",
                style = MaterialTheme.typography.labelSmall,
                color = SarthiColors.InkSubtle,
            )
        }
    }
}
