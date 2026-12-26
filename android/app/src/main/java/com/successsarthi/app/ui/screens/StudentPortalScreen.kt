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
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.Assessment
import androidx.compose.material.icons.outlined.Book
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.R
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.KpiCard
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.formatInr
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.util.Locale

@Composable
fun StudentPortalScreen(
    state: SarthiUiState,
    onRefresh: () -> Unit,
    onChangePassword: () -> Unit,
    onOpenVirtualCard: () -> Unit,
    onBackHome: () -> Unit,
    onSignOut: () -> Unit,
) {
    var selectedTab by remember { mutableIntStateOf(0) }
    var marksSubTab by remember { mutableIntStateOf(0) }
    val portal = state.studentPortal
    val student = portal?.student
    val schoolName = portal?.schoolName?.takeIf { it.isNotBlank() }
        ?: state.erpSnapshot?.settings?.schoolName?.takeIf { it.isNotBlank() }
        ?: "Success Sarthi"

    val sortedAttendance = remember(portal?.attendance, student?.id, student?.cardCode) {
        val studentId = student?.id.orEmpty()
        val studentCard = student?.cardCode.orEmpty().trim().uppercase(Locale.US)
        (portal?.attendance ?: emptyList())
            .filter { evt ->
                (studentId.isNotBlank() && evt.personId == studentId) ||
                    (studentCard.isNotBlank() && evt.cardCode.trim().uppercase(Locale.US) == studentCard)
            }
            .sortedByDescending { it.timestampMs }
    }
    val attendanceSummary = remember(sortedAttendance, portal?.attendanceSummary) {
        computeAttendanceSummary(sortedAttendance, portal?.attendanceSummary)
    }
    val sortedNotices = remember(portal?.notices) {
        (portal?.notices ?: emptyList()).sortedByDescending { it.scheduledAt }
    }
    val sortedBills = remember(portal?.bills) {
        (portal?.bills ?: emptyList()).sortedByDescending { "${it.dateKey}${it.createdAt}" }
    }
    val sortedHolidays = remember(portal?.holidays) {
        (portal?.holidays ?: emptyList()).sortedBy { it.date }
    }
    val totalPaid = remember(sortedBills) {
        sortedBills.filter { it.status == "paid" }.sumOf { it.total }
    }
    val marksSummary = remember(student?.marks) {
        summarizeMarksheet(student?.marks ?: emptyList())
    }

    Scaffold(
        containerColor = SarthiColors.Canvas,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            Surface(color = SarthiColors.SurfaceWhite, shadowElevation = 1.dp) {
                Column(modifier = Modifier.windowInsetsPadding(WindowInsets.statusBars)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, end = 4.dp, top = 10.dp, bottom = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = student?.name ?: "Student Portal",
                                style = MaterialTheme.typography.headlineSmall,
                                color = SarthiColors.Navy,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = if (student != null) {
                                    "Class ${student.className}-${student.section} · Roll #${student.rollNo} · ${student.loginId}"
                                } else {
                                    state.studentSession?.loginId.orEmpty()
                                },
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = SarthiColors.InkSubtle,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        IconButton(onClick = onBackHome) {
                            Icon(Icons.Outlined.Home, contentDescription = stringResource(R.string.cd_back), tint = SarthiColors.Navy)
                        }
                        IconButton(onClick = onRefresh) {
                            Icon(Icons.Outlined.Refresh, contentDescription = stringResource(R.string.cd_refresh), tint = SarthiColors.Navy)
                        }
                        IconButton(onClick = onChangePassword) {
                            Icon(Icons.Outlined.Key, contentDescription = "Change password", tint = SarthiColors.Navy)
                        }
                        IconButton(onClick = onSignOut) {
                            Icon(Icons.AutoMirrored.Outlined.Logout, contentDescription = stringResource(R.string.cd_sign_out), tint = SarthiColors.Navy)
                        }
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        },
        bottomBar = {
            NavigationBar(containerColor = SarthiColors.SurfaceWhite) {
                NavigationBarItem(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    icon = { Icon(Icons.Outlined.Dashboard, contentDescription = null) },
                    label = { Text("Overview", maxLines = 1) },
                )
                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    icon = { Icon(Icons.Outlined.Assessment, contentDescription = null) },
                    label = { Text("Marks", maxLines = 1) },
                )
                NavigationBarItem(
                    selected = selectedTab == 2,
                    onClick = { selectedTab = 2 },
                    icon = { Icon(Icons.Outlined.Nfc, contentDescription = null) },
                    label = { Text("Attend.", maxLines = 1) },
                )
                NavigationBarItem(
                    selected = selectedTab == 3,
                    onClick = { selectedTab = 3 },
                    icon = { Icon(Icons.Outlined.ReceiptLong, contentDescription = null) },
                    label = { Text("Fees", maxLines = 1) },
                )
                NavigationBarItem(
                    selected = selectedTab == 4,
                    onClick = { selectedTab = 4 },
                    icon = { Icon(Icons.Outlined.Campaign, contentDescription = null) },
                    label = { Text("Notices", maxLines = 1) },
                )
            }
        },
    ) { padding ->
        if (state.isRefreshing && student == null) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
                contentAlignment = Alignment.Center,
            ) {
                CircularProgressIndicator(color = SarthiColors.Navy)
            }
            return@Scaffold
        }

        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (!state.statusMessage.isNullOrBlank()) {
                item { InlineNoticeBanner(state.statusMessage, isSuccess = true) }
            }
            if (!state.errorMessage.isNullOrBlank()) {
                item { InlineNoticeBanner(state.errorMessage, isError = true) }
            }

            if (student == null) {
                item {
                    EmptyStateCard(
                        icon = Icons.Outlined.Dashboard,
                        title = "Loading Student Profile",
                        message = "Tap refresh if your data does not appear right away.",
                    )
                }
                return@LazyColumn
            }

            when (selectedTab) {
                0 -> {
                    item {
                        Surface(
                            color = SarthiColors.SurfaceWhite,
                            shape = MaterialTheme.shapes.medium,
                            border = BorderStroke(1.dp, SarthiColors.Border),
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(8.dp),
                                    border = BorderStroke(1.dp, SarthiColors.Border),
                                    modifier = Modifier.width(48.dp).aspectRatio(3f / 4f),
                                ) {
                                    SmartSchoolImage(
                                        url = student.photoUrl,
                                        contentDescription = "${student.name} passport photo",
                                        modifier = Modifier.fillMaxSize(),
                                    ) {
                                        Box(
                                            modifier = Modifier.fillMaxSize().background(SarthiColors.SurfaceSubtle),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Icon(Icons.Outlined.Person, contentDescription = null, tint = SarthiColors.InkSubtle)
                                        }
                                    }
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = "Guardian: ${student.guardianName}",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = SarthiColors.Navy,
                                    )
                                    Text(
                                        text = "${student.guardianPhone} · Photo: ${if (student.parentalConsent) "Granted" else "Private"}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkMuted,
                                    )
                                }
                                StatusPill(
                                    text = student.status.replaceFirstChar { it.uppercase(Locale.US) },
                                    containerColor = SarthiColors.SuccessBg,
                                    contentColor = SarthiColors.SuccessText,
                                )
                            }
                        }
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            KpiCard(
                                label = "Attendance (${attendanceSummary.distinctDays}d)",
                                value = "${student.attendancePct.toInt()}%",
                                accent = SarthiColors.Navy,
                                modifier = Modifier.weight(1f),
                            )
                            KpiCard(
                                label = "Overall (${marksSummary.overallGrade})",
                                value = if (student.marks.isNotEmpty()) {
                                    "${String.format(Locale.US, "%.1f", marksSummary.percentage)}%"
                                } else {
                                    "-"
                                },
                                accent = SarthiColors.GoldDark,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            KpiCard(
                                label = "Pending Fee",
                                value = formatInr(student.feeDue),
                                accent = if (student.feeDue > 0) SarthiColors.GoldDark else SarthiColors.SuccessText,
                                modifier = Modifier.weight(1f),
                            )
                            KpiCard(
                                label = "NFC Card",
                                value = student.cardCode.ifBlank { "Unlinked" },
                                accent = SarthiColors.Navy,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                    item {
                        Surface(
                            color = SarthiColors.SurfaceWhite,
                            shape = MaterialTheme.shapes.medium,
                            border = BorderStroke(1.dp, SarthiColors.Border),
                        ) {
                            Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(Icons.Outlined.Campaign, contentDescription = null, tint = SarthiColors.GoldDark, modifier = Modifier.size(18.dp))
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Text("Latest Notice", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                                    }
                                    TextButton(onClick = { selectedTab = 4 }) {
                                        Text("All (${sortedNotices.size})")
                                    }
                                }
                                val latest = sortedNotices.firstOrNull()
                                if (latest == null) {
                                    Text("No notices published for your class yet.", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                                } else {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        StatusPill(noticeAudienceLabel(latest), SarthiColors.Navy.copy(alpha = 0.08f), SarthiColors.Navy)
                                        Text(latest.scheduledAt, style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont), color = SarthiColors.InkSubtle)
                                    }
                                    Text(latest.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Ink)
                                    Text(latest.body, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                    item {
                        val latestTap = sortedAttendance.firstOrNull()
                        if (latestTap != null) {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text("Latest Attendance Tap", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                                    TextButton(onClick = { selectedTab = 2 }) {
                                        Text("History (${sortedAttendance.size})")
                                    }
                                }
                                AttendanceHistoryCard(latestTap)
                            }
                        }
                    }
                    item {
                        StudentMarksheetCard(
                            student = student,
                            schoolName = schoolName,
                            showAchievements = true,
                        )
                    }
                }
                1 -> {
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(
                                selected = marksSubTab == 0,
                                onClick = { marksSubTab = 0 },
                                label = { Text("Marksheet") },
                                leadingIcon = { Icon(Icons.Outlined.Assessment, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = SarthiColors.Navy,
                                    selectedLabelColor = Color.White,
                                    selectedLeadingIconColor = Color.White,
                                ),
                            )
                            FilterChip(
                                selected = marksSubTab == 1,
                                onClick = { marksSubTab = 1 },
                                label = { Text("Study & Exams (${portal.academics.size})") },
                                leadingIcon = { Icon(Icons.Outlined.Book, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = SarthiColors.Navy,
                                    selectedLabelColor = Color.White,
                                    selectedLeadingIconColor = Color.White,
                                ),
                            )
                        }
                    }
                    if (marksSubTab == 0) {
                        item {
                            StudentMarksheetCard(
                                student = student,
                                schoolName = schoolName,
                                showAchievements = true,
                            )
                        }
                    } else {
                        val items = portal.academics
                        if (items.isEmpty()) {
                            item {
                                EmptyStateCard(
                                    icon = Icons.Outlined.Book,
                                    title = "No Academic Posts Yet",
                                    message = "Homework, timetables, and exam dates for your class will appear here.",
                                )
                            }
                        } else {
                            items(items) { ac ->
                                Surface(
                                    color = SarthiColors.SurfaceWhite,
                                    shape = MaterialTheme.shapes.medium,
                                    border = BorderStroke(1.dp, SarthiColors.Border),
                                ) {
                                    Column(modifier = Modifier.fillMaxWidth().padding(14.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            StatusPill(ac.kind.uppercase(Locale.US), SarthiColors.GoldSoft, SarthiColors.GoldDark)
                                            Text(
                                                ac.dateOrSlot,
                                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                                color = SarthiColors.InkSubtle,
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(6.dp))
                                        Text(ac.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                                        Text("${ac.subject} · ${ac.teacherName}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                                    }
                                }
                            }
                        }
                    }
                }
                2 -> {
                    item {
                        Surface(
                            color = SarthiColors.Navy,
                            shape = MaterialTheme.shapes.medium,
                        ) {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    "Virtual Student ID Card (HCE)",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = Color.White,
                                )
                                Text(
                                    "Emulate your NFC attendance card on this phone for tap-in testing.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Color.White.copy(alpha = 0.85f),
                                )
                                Button(
                                    onClick = onOpenVirtualCard,
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = SarthiColors.Gold,
                                        contentColor = SarthiColors.Navy,
                                    ),
                                    modifier = Modifier.fillMaxWidth().height(48.dp),
                                ) {
                                    Text("Open Virtual Student Card", fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                    item { AttendanceSummaryRow(attendanceSummary) }
                    if (sortedAttendance.isEmpty()) {
                        item {
                            EmptyStateCard(
                                icon = Icons.Outlined.Nfc,
                                title = "No Attendance Taps Yet",
                                message = "Gate NFC check-ins and check-outs will appear here automatically.",
                            )
                        }
                    } else {
                        items(sortedAttendance) { evt ->
                            AttendanceHistoryCard(evt)
                        }
                    }
                }
                3 -> {
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            KpiCard(
                                label = "Total Paid",
                                value = formatInr(totalPaid),
                                accent = SarthiColors.SuccessText,
                                modifier = Modifier.weight(1f),
                            )
                            KpiCard(
                                label = "Pending Due",
                                value = formatInr(student.feeDue),
                                accent = if (student.feeDue > 0) SarthiColors.GoldDark else SarthiColors.SuccessText,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                    if (sortedBills.isEmpty()) {
                        item {
                            EmptyStateCard(
                                icon = Icons.Outlined.ReceiptLong,
                                title = "No Bills Recorded",
                                message = "Tuition, uniform, and book receipts will show here.",
                            )
                        }
                    } else {
                        items(sortedBills) { b ->
                            Surface(
                                color = SarthiColors.SurfaceWhite,
                                shape = MaterialTheme.shapes.medium,
                                border = BorderStroke(1.dp, SarthiColors.Border),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            b.billNumber,
                                            style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                            color = SarthiColors.Navy,
                                        )
                                        Text(
                                            "${b.dateKey} · ${b.paymentMode.uppercase(Locale.US)}",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = SarthiColors.InkSubtle,
                                        )
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            formatInr(b.total),
                                            style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                            color = SarthiColors.Navy,
                                        )
                                        Spacer(modifier = Modifier.height(2.dp))
                                        StatusPill(
                                            b.status.replaceFirstChar { it.uppercase(Locale.US) },
                                            if (b.status == "paid") SarthiColors.SuccessBg else SarthiColors.WarningBg,
                                            if (b.status == "paid") SarthiColors.SuccessText else SarthiColors.WarningText,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                4 -> {
                    if (sortedNotices.isEmpty()) {
                        item {
                            EmptyStateCard(
                                icon = Icons.Outlined.Campaign,
                                title = "No Notices Right Now",
                                message = "School announcements for your class will appear here.",
                            )
                        }
                    } else {
                        items(sortedNotices) { n ->
                            StudentNoticeCard(n)
                        }
                    }
                    if (sortedHolidays.isNotEmpty()) {
                        item {
                            HolidayListCard(sortedHolidays)
                        }
                    }
                }
            }
        }
    }
}
