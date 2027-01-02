package com.successsarthi.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.EmojiEvents
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.model.AttendanceEvent
import com.successsarthi.app.data.model.AttendanceSummary
import com.successsarthi.app.data.model.HolidayEvent
import com.successsarthi.app.data.model.NoticeRecord
import com.successsarthi.app.data.model.StudentMark
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.roundToInt

data class MarksheetSummary(
    val totalScore: Double,
    val totalMax: Double,
    val percentage: Double,
    val overallGrade: String,
    val passed: Boolean,
)

data class AttendanceBadgeVisual(
    val label: String,
    val bg: Color,
    val fg: Color,
)

fun calculateStudentGrade(score: Double, maxScore: Double): String {
    if (maxScore <= 0.0) return "-"
    val pct = (score / maxScore) * 100.0
    return when {
        pct >= 91.0 -> "A1"
        pct >= 81.0 -> "A2"
        pct >= 71.0 -> "B1"
        pct >= 61.0 -> "B2"
        pct >= 51.0 -> "C1"
        pct >= 41.0 -> "C2"
        pct >= 33.0 -> "D"
        else -> "E"
    }
}

fun summarizeMarksheet(marks: List<StudentMark>): MarksheetSummary {
    if (marks.isEmpty()) {
        return MarksheetSummary(0.0, 0.0, 0.0, "-", true)
    }
    val totalScore = marks.sumOf { it.score }
    val totalMax = marks.sumOf { it.maxScore }
    val pct = if (totalMax > 0.0) ((totalScore / totalMax) * 1000.0).roundToInt() / 10.0 else 0.0
    val grade = if (totalMax > 0.0) calculateStudentGrade(totalScore, totalMax) else "-"
    val passed = marks.all { m -> if (m.maxScore > 0.0) (m.score / m.maxScore) * 100.0 >= 33.0 else true }
    return MarksheetSummary(totalScore, totalMax, pct, grade, passed)
}

fun attendanceBadgeFor(evt: AttendanceEvent): AttendanceBadgeVisual {
    val s = evt.attendanceStatus.orEmpty().uppercase(Locale.US)
    return when {
        evt.eventType == "duplicate_ignored" || s == "DUPLICATE" ->
            AttendanceBadgeVisual("DUPLICATE", SarthiColors.SurfaceSubtle, SarthiColors.InkMuted)
        evt.eventType == "rejected_unknown" || evt.eventType == "rejected_blocked" || s == "REJECTED" ->
            AttendanceBadgeVisual("REJECTED", SarthiColors.DangerBg, SarthiColors.DangerText)
        evt.eventType == "tap_out" || s == "TAP_OUT" ->
            AttendanceBadgeVisual("TAP OUT", SarthiColors.InfoBg, SarthiColors.InfoText)
        s == "LATE" ->
            AttendanceBadgeVisual("LATE", SarthiColors.WarningBg, SarthiColors.WarningText)
        else ->
            AttendanceBadgeVisual("PRESENT", SarthiColors.SuccessBg, SarthiColors.SuccessText)
    }
}

fun computeAttendanceSummary(events: List<AttendanceEvent>, serverSummary: AttendanceSummary?): AttendanceSummary {
    if (serverSummary != null) return serverSummary
    val days = mutableSetOf<String>()
    var present = 0
    var late = 0
    var tapOut = 0
    var duplicate = 0
    var rejected = 0
    for (evt in events) {
        when (attendanceBadgeFor(evt).label) {
            "PRESENT" -> {
                present++
                if (evt.dateKey.isNotBlank()) days.add(evt.dateKey)
            }
            "LATE" -> {
                late++
                if (evt.dateKey.isNotBlank()) days.add(evt.dateKey)
            }
            "TAP OUT" -> {
                tapOut++
                if (evt.dateKey.isNotBlank()) days.add(evt.dateKey)
            }
            "DUPLICATE" -> duplicate++
            "REJECTED" -> rejected++
        }
    }
    return AttendanceSummary(
        totalRecords = events.size,
        distinctDays = days.size,
        presentCount = present,
        lateCount = late,
        tapOutCount = tapOut,
        duplicateCount = duplicate,
        rejectedCount = rejected,
    )
}

fun formatIstDateTime(timestampMs: Long, fallbackDate: String): String {
    if (timestampMs <= 0L) return fallbackDate
    return try {
        val df = SimpleDateFormat("dd MMM yyyy, hh:mm a", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("Asia/Kolkata")
        }
        df.format(Date(timestampMs))
    } catch (_: Exception) {
        fallbackDate
    }
}

data class StudentDailyAttendanceRow(
    val dateKey: String,
    val status: String, // "PRESENT", "LATE", "ABSENT"
    val tapInMs: Long?,
    val tapOutMs: Long?,
)

fun buildStudentDailyAttendanceRows(
    events: List<AttendanceEvent>,
    holidays: List<HolidayEvent>,
    todayDateKey: String,
    lookbackDays: Int = 14,
): List<StudentDailyAttendanceRow> {
    val validEvents = events.filter { evt ->
        evt.dateKey.isNotBlank() &&
            evt.eventType != "rejected_unknown" &&
            evt.eventType != "rejected_blocked" &&
            evt.eventType != "duplicate_ignored" &&
            !evt.attendanceStatus.equals("REJECTED", ignoreCase = true) &&
            !evt.attendanceStatus.equals("DUPLICATE", ignoreCase = true)
    }
    val byDate = validEvents.groupBy { it.dateKey }
    val holidayDates = holidays.filter { it.kind.equals("holiday", ignoreCase = true) }.map { it.date }.toSet()

    val istTz = TimeZone.getTimeZone("Asia/Kolkata")
    val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = istTz }
    val cal = java.util.Calendar.getInstance(istTz)
    cal.time = try { sdf.parse(todayDateKey) ?: Date() } catch (_: Exception) { Date() }

    val candidateDates = linkedSetOf<String>()
    candidateDates.addAll(byDate.keys)
    var checked = 0
    while (checked < lookbackDays) {
        val dow = cal.get(java.util.Calendar.DAY_OF_WEEK)
        val key = sdf.format(cal.time)
        if (dow != java.util.Calendar.SUNDAY && key !in holidayDates) {
            candidateDates.add(key)
        }
        cal.add(java.util.Calendar.DAY_OF_YEAR, -1)
        checked++
    }

    return candidateDates
        .sortedDescending()
        .map { dateKey ->
            val dayEvts = byDate[dateKey].orEmpty()
            val tapIn = dayEvts
                .filter { it.eventType == "tap_in" || it.eventType == "manual_correction" }
                .minByOrNull { it.timestampMs }
            val tapOut = dayEvts
                .filter { it.eventType == "tap_out" }
                .maxByOrNull { it.timestampMs }
            val status = when {
                tapIn == null && tapOut == null -> "ABSENT"
                tapIn?.attendanceStatus.equals("LATE", ignoreCase = true) -> "LATE"
                else -> "PRESENT"
            }
            StudentDailyAttendanceRow(
                dateKey = dateKey,
                status = status,
                tapInMs = tapIn?.timestampMs,
                tapOutMs = tapOut?.timestampMs,
            )
        }
}

fun noticeAudienceLabel(notice: NoticeRecord, sectionsEnabled: Boolean = true): String = when (notice.audience.lowercase(Locale.US)) {
    "everyone" -> "All Students"
    "class" -> "Class ${notice.targetValue}".trim()
    "section" -> {
        val label = if (!sectionsEnabled) {
            com.successsarthi.app.data.model.splitClassTag(notice.targetValue, false).first
        } else notice.targetValue
        (if (sectionsEnabled) "Section " else "Class ") + label.trim()
    }
    else -> "Personal Notice"
}

private fun formatScoreNumber(value: Double): String {
    val asInt = value.toInt()
    return if (value == asInt.toDouble()) asInt.toString() else String.format(Locale.US, "%.1f", value)
}

private fun gradeColors(grade: String): Pair<Color, Color> = when {
    grade.startsWith("A") -> SarthiColors.SuccessBg to SarthiColors.SuccessText
    grade.startsWith("B") -> SarthiColors.InfoBg to SarthiColors.InfoText
    grade.startsWith("C") -> SarthiColors.WarningBg to SarthiColors.WarningText
    grade == "D" -> SarthiColors.WarningAltBg to SarthiColors.WarningAltText
    grade == "E" -> SarthiColors.DangerBg to SarthiColors.DangerText
    else -> SarthiColors.SurfaceSubtle to SarthiColors.InkMuted
}

@Composable
fun StudentMarksheetCard(
    student: StudentRecord,
    schoolName: String,
    showAchievements: Boolean = true,
    sectionsEnabled: Boolean = true,
) {
    val summary = summarizeMarksheet(student.marks)

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Surface(color = SarthiColors.Navy) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "$schoolName · Report Card".uppercase(Locale.US),
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                                color = SarthiColors.Gold,
                            )
                            Text(
                                text = student.name,
                                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                                color = Color.White,
                            )
                            Text(
                                text = "Class ${com.successsarthi.app.data.model.formatClassLabel(student.className, student.section, sectionsEnabled)} · Roll #${student.rollNo}",
                                style = MaterialTheme.typography.bodySmall,
                                color = Color.White.copy(alpha = 0.8f),
                            )
                        }
                        if (student.marks.isNotEmpty()) {
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    text = "${String.format(Locale.US, "%.1f", summary.percentage)}%",
                                    style = MaterialTheme.typography.headlineSmall.copy(
                                        fontFamily = JetBrainsMonoFont,
                                        fontWeight = FontWeight.Bold,
                                    ),
                                    color = SarthiColors.Gold,
                                )
                                Text(
                                    text = "Grade ${summary.overallGrade} · ${if (summary.passed) "Pass" else "Review"}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color.White.copy(alpha = 0.88f),
                                )
                            }
                        }
                    }
                }

                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (student.marks.isEmpty()) {
                        Text(
                            text = "No marks published for this student yet.",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                    } else {
                        student.marks.forEachIndexed { idx, mark ->
                            val pct = if (mark.maxScore > 0.0) {
                                ((mark.score / mark.maxScore).coerceIn(0.0, 1.0)).toFloat()
                            } else {
                                0f
                            }
                            val grade = mark.grade.ifBlank { calculateStudentGrade(mark.score, mark.maxScore) }
                            val (gBg, gFg) = gradeColors(grade)
                            val barColor = when {
                                pct >= 0.75f -> SarthiColors.SuccessText
                                pct >= 0.45f -> SarthiColors.GoldDark
                                else -> SarthiColors.DangerText
                            }

                            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = mark.subject,
                                            style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Medium),
                                            color = SarthiColors.Ink,
                                        )
                                        if (!mark.examName.isNullOrBlank()) {
                                            Text(
                                                text = mark.examName,
                                                style = MaterialTheme.typography.labelSmall,
                                                color = SarthiColors.InkSubtle,
                                            )
                                        }
                                    }
                                    Text(
                                        text = "${formatScoreNumber(mark.score)}/${formatScoreNumber(mark.maxScore)}",
                                        style = MaterialTheme.typography.bodySmall.copy(
                                            fontFamily = JetBrainsMonoFont,
                                            fontWeight = FontWeight.SemiBold,
                                        ),
                                        color = SarthiColors.Navy,
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    StatusPill(grade, gBg, gFg)
                                }
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(6.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(SarthiColors.SurfaceSubtle),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth(pct)
                                            .height(6.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(barColor),
                                    )
                                }
                            }
                            if (idx < student.marks.lastIndex) {
                                HorizontalDivider(color = SarthiColors.Border)
                            }
                        }

                        HorizontalDivider(color = SarthiColors.Navy.copy(alpha = 0.25f), thickness = 1.5.dp)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "Total / Overall",
                                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.Bold),
                                color = SarthiColors.Navy,
                            )
                            Text(
                                text = "${formatScoreNumber(summary.totalScore)}/${formatScoreNumber(summary.totalMax)} · ${
                                    String.format(Locale.US, "%.1f", summary.percentage)
                                }% (${summary.overallGrade})",
                                style = MaterialTheme.typography.labelLarge.copy(
                                    fontFamily = JetBrainsMonoFont,
                                    fontWeight = FontWeight.Bold,
                                ),
                                color = SarthiColors.Navy,
                            )
                        }
                    }

                    Surface(
                        color = SarthiColors.SurfaceSubtle,
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, SarthiColors.Border),
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = "TEACHER REMARKS",
                                style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                                color = SarthiColors.InkSubtle,
                            )
                            Text(
                                text = student.lastRemarks.ifBlank { "No teacher remarks recorded yet." },
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.Ink,
                            )
                        }
                    }
                }
            }
        }

        if (showAchievements) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            imageVector = Icons.Outlined.EmojiEvents,
                            contentDescription = null,
                            tint = SarthiColors.GoldDark,
                            modifier = Modifier.size(18.dp),
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "Achievements & Recognition",
                            style = MaterialTheme.typography.titleSmall,
                            color = SarthiColors.Navy,
                        )
                    }
                    if (student.achievements.isEmpty()) {
                        Text(
                            text = "No achievements recorded yet.",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                    } else {
                        student.achievements.forEach { ach ->
                            Surface(
                                color = SarthiColors.GoldSoft,
                                shape = MaterialTheme.shapes.small,
                                border = BorderStroke(1.dp, SarthiColors.GoldDark.copy(alpha = 0.25f)),
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.EmojiEvents,
                                        contentDescription = null,
                                        tint = SarthiColors.GoldDark,
                                        modifier = Modifier.size(16.dp),
                                    )
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text(
                                        text = ach,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.Ink,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun AttendanceSummaryRow(summary: AttendanceSummary) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        AttendanceCountTile("Days", summary.distinctDays, SarthiColors.SurfaceWhite, SarthiColors.Navy, Modifier.weight(1f))
        AttendanceCountTile("Present", summary.presentCount, SarthiColors.SuccessBg, SarthiColors.SuccessText, Modifier.weight(1f))
        AttendanceCountTile("Late", summary.lateCount, SarthiColors.WarningBg, SarthiColors.WarningText, Modifier.weight(1f))
        AttendanceCountTile("Tap-Out", summary.tapOutCount, SarthiColors.InfoBg, SarthiColors.InfoText, Modifier.weight(1f))
    }
}

@Composable
private fun AttendanceCountTile(
    label: String,
    value: Int,
    bg: Color,
    fg: Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = bg,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, fg.copy(alpha = 0.2f)),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                text = value.toString(),
                style = MaterialTheme.typography.titleMedium.copy(
                    fontFamily = JetBrainsMonoFont,
                    fontWeight = FontWeight.Bold,
                ),
                color = fg,
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = fg,
                maxLines = 1,
            )
        }
    }
}

@Composable
fun AttendanceHistoryCard(evt: AttendanceEvent) {
    val badge = attendanceBadgeFor(evt)
    val detail = buildString {
        append(evt.reason?.takeIf { it.isNotBlank() } ?: "Card ${evt.cardCode}")
        if (!evt.credentialType.isNullOrBlank()) {
            append(" · ${evt.credentialType}")
        }
    }

    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f).padding(end = 8.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    text = formatIstDateTime(evt.timestampMs, evt.dateKey),
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                )
                Text(
                    text = detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.InkMuted,
                )
            }
            StatusPill(badge.label, badge.bg, badge.fg)
        }
    }
}

@Composable
fun StudentNoticeCard(notice: NoticeRecord, sectionsEnabled: Boolean = true) {
    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    StatusPill(noticeAudienceLabel(notice, sectionsEnabled), SarthiColors.Navy.copy(alpha = 0.08f), SarthiColors.Navy)
                    StatusPill(
                        notice.status.replaceFirstChar { it.uppercase(Locale.US) },
                        SarthiColors.SurfaceSubtle,
                        SarthiColors.InkMuted,
                    )
                }
                Text(
                    text = notice.scheduledAt,
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                    color = SarthiColors.InkSubtle,
                )
            }
            Text(notice.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
            Text(notice.body, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
            if (!notice.senderName.isNullOrBlank()) {
                Text(
                    text = "From: ${notice.senderName}${if (!notice.senderRole.isNullOrBlank()) " (${notice.senderRole})" else ""}",
                    style = MaterialTheme.typography.labelSmall,
                    color = SarthiColors.InkSubtle,
                )
            }
        }
    }
}

@Composable
fun HolidayListCard(holidays: List<HolidayEvent>) {
    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    imageVector = Icons.Outlined.CalendarMonth,
                    contentDescription = null,
                    tint = SarthiColors.Navy,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "School Holidays & Events (${holidays.size})",
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                )
            }
            holidays.forEachIndexed { idx, h ->
                val (bg, fg) = when (h.kind.lowercase(Locale.US)) {
                    "exam" -> SarthiColors.DangerBg to SarthiColors.DangerText
                    "event" -> SarthiColors.InfoBg to SarthiColors.InfoText
                    else -> SarthiColors.WarningBg to SarthiColors.WarningText
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        modifier = Modifier.weight(1f).padding(end = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        StatusPill(h.kind.replaceFirstChar { it.uppercase(Locale.US) }, bg, fg)
                        Text(h.title, style = MaterialTheme.typography.bodySmall, color = SarthiColors.Ink)
                    }
                    Text(
                        text = h.date,
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                        color = SarthiColors.InkSubtle,
                    )
                }
                if (idx < holidays.lastIndex) {
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        }
    }
}
