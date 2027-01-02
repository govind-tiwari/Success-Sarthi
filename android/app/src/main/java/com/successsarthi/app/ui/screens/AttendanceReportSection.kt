package com.successsarthi.app.ui.screens

import android.widget.Toast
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.model.AssignableRole
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.areSectionsEnabled
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.data.model.splitClassTag
import com.successsarthi.app.ui.components.AttendanceDailyRow
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.SarthiDropdown
import androidx.compose.material.icons.outlined.FilterList
import com.successsarthi.app.ui.components.SarthiFilterBottomSheet
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.buildDailyAttendanceReport
import com.successsarthi.app.ui.components.exportAttendanceCsv
import com.successsarthi.app.ui.components.exportAttendancePdf
import com.successsarthi.app.ui.components.formatIstClockShort
import com.successsarthi.app.ui.components.formatIstDatePretty
import com.successsarthi.app.ui.components.shareReportFile
import com.successsarthi.app.ui.components.shiftIstDateKey
import com.successsarthi.app.ui.components.todayIstDateKey
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors

@Composable
fun AttendanceReportSection(
    snapshot: ErpSnapshot,
    currentUserEmail: String? = null,
    currentUserName: String? = null,
    currentUserRole: String? = null,
) {
    val context = LocalContext.current
    val normalizedRole = AssignableRole.normalize(currentUserRole)
    val isTeacherOnly = normalizedRole == AssignableRole.TEACHER

    val linkedTeacher = remember(snapshot.staff, currentUserEmail, currentUserName) {
        snapshot.staff.firstOrNull { stf ->
            (!currentUserEmail.isNullOrBlank() && stf.email.equals(currentUserEmail, ignoreCase = true)) ||
                (!currentUserName.isNullOrBlank() && stf.name.equals(currentUserName, ignoreCase = true))
        }
    }

    val sectionsEnabled = snapshot.settings.areSectionsEnabled()

    val allClassPairs = remember(snapshot.classes, snapshot.students, sectionsEnabled) {
        val fromClasses = snapshot.classes.map { formatClassLabel(it.name, it.section, sectionsEnabled) }
        val fromStudents = snapshot.students.map { formatClassLabel(it.className, it.section, sectionsEnabled) }
        (fromClasses + fromStudents)
            .map { it.trim() }
            .filter { it.isNotBlank() && it != "-" }
            .distinct()
            .sorted()
    }

    val teacherClassPairs = remember(allClassPairs, snapshot.classes, linkedTeacher, currentUserName, sectionsEnabled) {
        val assigned = linkedTeacher?.assignedClasses.orEmpty()
            .map {
                val (c, s) = splitClassTag(it, sectionsEnabled)
                formatClassLabel(c, s, sectionsEnabled).trim()
            }
            .filter { it.isNotBlank() }
        val asClassTeacher = snapshot.classes
            .filter { cls ->
                (linkedTeacher != null && cls.classTeacherId == linkedTeacher.id) ||
                    (!currentUserName.isNullOrBlank() && cls.teacherName.equals(currentUserName, ignoreCase = true))
            }
            .map { formatClassLabel(it.name, it.section, sectionsEnabled) }
        val combined = (assigned + asClassTeacher).distinct()
        if (combined.isNotEmpty()) combined.sorted() else allClassPairs
    }

    val selectablePairs = if (isTeacherOnly) teacherClassPairs else allClassPairs
    val classScopeOptions = remember(selectablePairs, isTeacherOnly) {
        if (isTeacherOnly && selectablePairs.isNotEmpty()) {
            val allLabel = if (selectablePairs.size > 1) listOf("ALL" to "My Assigned Classes") else emptyList()
            allLabel + selectablePairs.map { it to "Class $it" }
        } else {
            listOf("ALL" to "Whole School") + selectablePairs.map { it to "Class $it" }
        }
    }

    var selectedScope by remember(classScopeOptions) {
        mutableStateOf(classScopeOptions.firstOrNull()?.first ?: "ALL")
    }
    var selectedDateKey by remember { mutableStateOf(todayIstDateKey()) }
    val todayKey = remember { todayIstDateKey() }

    val scopedStudents = remember(snapshot.students, selectedScope, selectablePairs, isTeacherOnly, sectionsEnabled) {
        when {
            selectedScope == "ALL" && isTeacherOnly && selectablePairs.isNotEmpty() -> {
                snapshot.students.filter { stu -> formatClassLabel(stu.className, stu.section, sectionsEnabled) in selectablePairs }
            }
            selectedScope == "ALL" -> snapshot.students
            else -> snapshot.students.filter { stu -> formatClassLabel(stu.className, stu.section, sectionsEnabled) == selectedScope }
        }
    }

    val scopeDisplayLabel = remember(selectedScope, isTeacherOnly) {
        when {
            selectedScope == "ALL" && isTeacherOnly -> "My Classes"
            selectedScope == "ALL" -> "Whole School"
            else -> "Class $selectedScope"
        }
    }

    val report = remember(snapshot.settings.schoolName, scopeDisplayLabel, selectedDateKey, scopedStudents, snapshot.attendance, sectionsEnabled) {
        buildDailyAttendanceReport(
            schoolName = snapshot.settings.schoolName,
            scopeLabel = scopeDisplayLabel,
            dateKey = selectedDateKey,
            students = scopedStudents,
            events = snapshot.attendance,
            sectionsEnabled = sectionsEnabled,
        )
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // Filter Card: Class Dropdown + Date Picker + Export Buttons
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = if (isTeacherOnly) "Class Attendance Report" else "Daily Attendance Report",
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                )

                var showScopeSheet by remember { mutableStateOf(false) }
                Surface(
                    onClick = { showScopeSheet = true },
                    shape = MaterialTheme.shapes.small,
                    color = SarthiColors.SurfaceSubtle,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(
                                text = if (isTeacherOnly) "Your Class" else "Class / Scope",
                                style = MaterialTheme.typography.labelSmall,
                                color = SarthiColors.InkSubtle,
                            )
                            Text(
                                text = scopeDisplayLabel,
                                style = MaterialTheme.typography.titleSmall,
                                color = SarthiColors.Navy,
                            )
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.FilterList,
                                contentDescription = "Filter class",
                                tint = SarthiColors.Navy,
                                modifier = Modifier.size(18.dp),
                            )
                            Text("Filter", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                        }
                    }
                }
                if (showScopeSheet) {
                    SarthiFilterBottomSheet(
                        title = if (isTeacherOnly) "Select Your Class" else "Filter by Class / Scope",
                        options = classScopeOptions,
                        selectedValue = selectedScope,
                        onSelect = { selectedScope = it },
                        onDismiss = { showScopeSheet = false },
                    )
                }

                // Date Selector Row
                Surface(
                    color = SarthiColors.SurfaceSubtle,
                    shape = MaterialTheme.shapes.small,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        IconButton(onClick = { selectedDateKey = shiftIstDateKey(selectedDateKey, -1) }) {
                            Icon(Icons.AutoMirrored.Outlined.KeyboardArrowLeft, contentDescription = "Previous day", tint = SarthiColors.Navy)
                        }
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                text = formatIstDatePretty(selectedDateKey),
                                style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = SarthiColors.Navy,
                            )
                            if (selectedDateKey != todayKey) {
                                TextButton(onClick = { selectedDateKey = todayKey }) {
                                    Text("Jump to Today", style = MaterialTheme.typography.labelSmall)
                                }
                            } else {
                                Text("Today", style = MaterialTheme.typography.labelSmall, color = SarthiColors.SuccessText)
                            }
                        }
                        IconButton(
                            onClick = { selectedDateKey = shiftIstDateKey(selectedDateKey, 1) },
                            enabled = selectedDateKey < todayKey,
                        ) {
                            Icon(
                                Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                                contentDescription = "Next day",
                                tint = if (selectedDateKey < todayKey) SarthiColors.Navy else SarthiColors.InkSubtle,
                            )
                        }
                    }
                }

                // Export Buttons: Excel (.csv) & PDF
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedButton(
                        onClick = {
                            try {
                                val file = exportAttendanceCsv(context, report)
                                shareReportFile(context, file, "text/csv", "Export Attendance to Excel")
                            } catch (e: Exception) {
                                Toast.makeText(context, "Export failed: ${e.message}", Toast.LENGTH_SHORT).show()
                            }
                        },
                        enabled = report.rows.isNotEmpty(),
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) {
                        Icon(Icons.Outlined.TableChart, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Excel", maxLines = 1)
                    }
                    Button(
                        onClick = {
                            try {
                                val file = exportAttendancePdf(context, report)
                                shareReportFile(context, file, "application/pdf", "Export Attendance PDF")
                            } catch (e: Exception) {
                                Toast.makeText(context, "PDF export failed: ${e.message}", Toast.LENGTH_SHORT).show()
                            }
                        },
                        enabled = report.rows.isNotEmpty(),
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) {
                        Icon(Icons.Outlined.PictureAsPdf, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("PDF", maxLines = 1)
                    }
                }
            }
        }

        // Summary KPI Strip
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            ReportCountTile("Total", report.totalStudents, SarthiColors.SurfaceWhite, SarthiColors.Navy, Modifier.weight(1f))
            ReportCountTile("Present", report.presentCount, SarthiColors.SuccessBg, SarthiColors.SuccessText, Modifier.weight(1f))
            ReportCountTile("Late", report.lateCount, SarthiColors.WarningBg, SarthiColors.WarningText, Modifier.weight(1f))
            ReportCountTile("Absent", report.absentCount, SarthiColors.DangerBg, SarthiColors.DangerText, Modifier.weight(1f))
        }

        // Student-wise Daily Register
        if (report.rows.isEmpty()) {
            EmptyStateCard(
                icon = Icons.Outlined.Description,
                title = "No Students in $scopeDisplayLabel",
                message = "Enroll students in People & Classes or switch the class filter above.",
            )
        } else {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(SarthiColors.SurfaceSubtle)
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "$scopeDisplayLabel Register (${report.rows.size})",
                            style = MaterialTheme.typography.labelLarge,
                            color = SarthiColors.Navy,
                        )
                        StatusPill("${report.attendancePct}% Present", SarthiColors.Navy.copy(alpha = 0.08f), SarthiColors.Navy)
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                    report.rows.forEachIndexed { idx, row ->
                        StudentAttendanceReportRow(row, sectionsEnabled)
                        if (idx < report.rows.lastIndex) {
                            HorizontalDivider(color = SarthiColors.Border)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ReportCountTile(
    label: String,
    value: Int,
    bg: Color,
    fg: Color,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = bg,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, fg.copy(alpha = 0.22f)),
        modifier = modifier,
    ) {
        Column(
            modifier = Modifier.padding(vertical = 10.dp, horizontal = 6.dp),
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
            Text(label, style = MaterialTheme.typography.labelSmall, color = fg, maxLines = 1)
        }
    }
}

@Composable
private fun StudentAttendanceReportRow(row: AttendanceDailyRow, sectionsEnabled: Boolean = true) {
    val (badgeBg, badgeFg) = when (row.status) {
        "PRESENT" -> SarthiColors.SuccessBg to SarthiColors.SuccessText
        "LATE" -> SarthiColors.WarningBg to SarthiColors.WarningText
        else -> SarthiColors.DangerBg to SarthiColors.DangerText
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Surface(
            shape = RoundedCornerShape(8.dp),
            border = BorderStroke(1.dp, SarthiColors.Border),
            color = SarthiColors.SurfaceSubtle,
            modifier = Modifier.width(36.dp).aspectRatio(3f / 4f),
        ) {
            SmartSchoolImage(
                url = row.student.photoUrl,
                contentDescription = null,
                modifier = Modifier.fillMaxSize(),
            ) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Icon(Icons.Outlined.Person, contentDescription = null, tint = SarthiColors.InkSubtle, modifier = Modifier.size(18.dp))
                }
            }
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = row.student.name,
                style = MaterialTheme.typography.labelLarge,
                color = SarthiColors.Ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = "${row.student.loginId} · ${formatClassLabel(row.student.className, row.student.section, sectionsEnabled)}",
                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                color = SarthiColors.InkSubtle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = "In: ${formatIstClockShort(row.tapInMs)}  ·  Out: ${formatIstClockShort(row.tapOutMs)}",
                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                color = SarthiColors.InkMuted,
            )
        }
        StatusPill(row.status, badgeBg, badgeFg)
    }
}
