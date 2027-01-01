package com.successsarthi.app.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.Assessment
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.Book
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.R
import com.successsarthi.app.data.model.AcademicAttachment
import com.successsarthi.app.data.model.AcademicItem
import com.successsarthi.app.notifications.NotificationBellButton
import com.successsarthi.app.ui.components.BrandCrest
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.KpiCard
import com.successsarthi.app.ui.components.LocalSchoolLogoUrl
import com.successsarthi.app.ui.components.OfflineNoticeBanner
import com.successsarthi.app.ui.components.PortalSkeletonScreen
import com.successsarthi.app.ui.components.SchoolLogoLoader
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.elasticListOverscroll
import com.successsarthi.app.ui.components.formatInr
import com.successsarthi.app.ui.components.BackToTopButton
import com.successsarthi.app.ui.components.SarthiConfirmBottomSheet
import com.successsarthi.app.ui.components.leftEdgeSwipeBack
import com.successsarthi.app.ui.components.rememberSarthiViewModel
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import kotlinx.coroutines.launch
import java.util.Locale

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun StudentPortalScreen(
    state: SarthiUiState,
    onRefresh: () -> Unit,
    onOpenNotifications: () -> Unit,
    onConsumeDeepLink: () -> Unit,
    onChangePassword: () -> Unit,
    onBackHome: () -> Unit,
    onSignOut: () -> Unit,
) {
    val vm = rememberSarthiViewModel()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) {
        vm?.ensureConnectivityObserver(context.applicationContext)
    }
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, vm) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                vm?.refreshActiveSessionSilently()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    var selectedTab by androidx.compose.runtime.saveable.rememberSaveable { mutableIntStateOf(0) }
    var marksSubTab by androidx.compose.runtime.saveable.rememberSaveable { mutableIntStateOf(0) }
    var openingAttachmentKey by remember { mutableStateOf<String?>(null) }
    var attachmentError by remember { mutableStateOf<String?>(null) }
    var overflowMenuOpen by remember { mutableStateOf(false) }
    var showSignOutDialog by remember { mutableStateOf(false) }
    LaunchedEffect(state.pendingDeepLinkRoute) {
        val raw = state.pendingDeepLinkRoute?.trim()?.lowercase() ?: return@LaunchedEffect
        selectedTab = when (raw) {
            "marks" -> {
                marksSubTab = 0
                1
            }
            "academics", "homework" -> {
                marksSubTab = 1
                1
            }
            "exams", "timetable" -> {
                marksSubTab = 2
                1
            }
            "attendance" -> 2
            "fees", "billing" -> 3
            "notices", "holidays" -> 4
            else -> 0
        }
        onConsumeDeepLink()
    }
    val portal = state.studentPortal
    val student = portal?.student
    val schoolName = portal?.schoolName?.takeIf { it.isNotBlank() }
        ?: state.erpSnapshot?.settings?.schoolName?.takeIf { it.isNotBlank() }
        ?: state.publicSettings.schoolName.ifBlank { "Success Sarthi" }
    val activeLogoUrl = state.publicSettings.schoolLogoUrl ?: state.erpSnapshot?.settings?.schoolLogoUrl

    val todayKey = remember { com.successsarthi.app.ui.components.todayIstDateKey() }
    val sortedAttendance = remember(portal?.attendance, student?.id, student?.loginId, student?.cardCode, student?.cardUid) {
        val studentId = student?.id.orEmpty()
        val studentLoginId = student?.loginId.orEmpty()
        val studentCard = student?.cardCode.orEmpty().trim().uppercase(Locale.US)
        val studentUid = com.successsarthi.app.nfc.protocol.ApduProtocol.normalizeNfcIdentifier(student?.cardUid.orEmpty())
        (portal?.attendance ?: emptyList())
            .filter { evt ->
                val evtCode = evt.cardCode.trim().uppercase(Locale.US)
                val evtUid = com.successsarthi.app.nfc.protocol.ApduProtocol.normalizeNfcIdentifier(evtCode)
                (studentId.isNotBlank() && evt.personId == studentId) ||
                    (studentLoginId.isNotBlank() && evt.personId.equals(studentLoginId, ignoreCase = true)) ||
                    (studentCard.isNotBlank() && evtCode == studentCard) ||
                    (studentUid.length >= 4 && evtUid == studentUid)
            }
            .sortedByDescending { it.timestampMs }
    }
    val attendanceSummary = remember(sortedAttendance, portal?.attendanceSummary) {
        computeAttendanceSummary(sortedAttendance, portal?.attendanceSummary)
    }
    val dailyRows = remember(sortedAttendance, portal?.holidays, todayKey) {
        buildStudentDailyAttendanceRows(sortedAttendance, portal?.holidays ?: emptyList(), todayKey)
    }
    val todayRow = remember(dailyRows, todayKey) { dailyRows.firstOrNull { it.dateKey == todayKey } }
    val absentDaysCount = remember(dailyRows) { dailyRows.count { it.status == "ABSENT" } }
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
    val homeworkItems = remember(portal?.academics) {
        (portal?.academics ?: emptyList()).filter {
            it.published && it.kind.equals("homework", ignoreCase = true)
        }
    }
    val classTimetableItems = remember(portal?.academics) {
        (portal?.academics ?: emptyList()).filter {
            it.published && it.kind.equals("timetable", ignoreCase = true)
        }
    }
    val examTimetableItems = remember(portal?.academics) {
        (portal?.academics ?: emptyList()).filter {
            it.published && it.kind.equals("exam", ignoreCase = true)
        }
    }
    val otherAcademicCount = classTimetableItems.size + examTimetableItems.size

    val listState = rememberLazyListState()
    CompositionLocalProvider(LocalSchoolLogoUrl provides activeLogoUrl) {
        Scaffold(
            modifier = Modifier.leftEdgeSwipeBack(onBack = onBackHome),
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
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = SarthiColors.SurfaceWhite,
                                modifier = Modifier.size(34.dp).clip(RoundedCornerShape(8.dp)),
                            ) {
                                SmartSchoolImage(
                                    url = activeLogoUrl,
                                    contentDescription = schoolName,
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier.fillMaxSize(),
                                ) {
                                    BrandCrest(sizeDp = 34)
                                }
                            }
                            Spacer(modifier = Modifier.width(10.dp))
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
                                        "Class ${com.successsarthi.app.data.model.formatClassLabel(student.className, student.section, portal.sectionsEnabled != false)} · Roll #${student.rollNo} · ${student.loginId}"
                                    } else {
                                        state.studentSession?.loginId.orEmpty()
                                    },
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        Box {
                            IconButton(onClick = { overflowMenuOpen = true }) {
                                Icon(Icons.Outlined.MoreVert, contentDescription = "More options", tint = SarthiColors.Navy)
                            }
                            DropdownMenu(
                                expanded = overflowMenuOpen,
                                onDismissRequest = { overflowMenuOpen = false },
                            ) {
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.cd_school_home)) },
                                    leadingIcon = { Icon(Icons.Outlined.Home, contentDescription = null) },
                                    onClick = {
                                        overflowMenuOpen = false
                                        onBackHome()
                                    },
                                )
                                DropdownMenuItem(
                                    text = { Text("Change Password") },
                                    leadingIcon = { Icon(Icons.Outlined.Key, contentDescription = null) },
                                    onClick = {
                                        overflowMenuOpen = false
                                        onChangePassword()
                                    },
                                )
                                DropdownMenuItem(
                                    text = { Text("Sign Out") },
                                    leadingIcon = { Icon(Icons.AutoMirrored.Outlined.Logout, contentDescription = null, tint = SarthiColors.DangerText) },
                                    onClick = {
                                        overflowMenuOpen = false
                                        showSignOutDialog = true
                                    },
                                )
                            }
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
                    label = { Text("Overview", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                )
                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    icon = { Icon(Icons.Outlined.Assessment, contentDescription = null) },
                    label = { Text("Marks", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                )
                NavigationBarItem(
                    selected = selectedTab == 2,
                    onClick = { selectedTab = 2 },
                    icon = { Icon(Icons.Outlined.Nfc, contentDescription = null) },
                    label = { Text("Attendance", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                )
                NavigationBarItem(
                    selected = selectedTab == 3,
                    onClick = { selectedTab = 3 },
                    icon = { Icon(Icons.Outlined.ReceiptLong, contentDescription = null) },
                    label = { Text("Fees", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                )
                NavigationBarItem(
                    selected = selectedTab == 4,
                    onClick = { selectedTab = 4 },
                    icon = { Icon(Icons.Outlined.Campaign, contentDescription = null) },
                    label = { Text("Notices", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                )
            }
        },
    ) { padding ->
        if (state.isRefreshing && student == null) {
            PortalSkeletonScreen(
                showHero = false,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
            )
            return@Scaffold
        }

        LaunchedEffect(state.statusMessage, state.errorMessage) {
            when {
                !state.errorMessage.isNullOrBlank() -> {
                    kotlinx.coroutines.delay(4_500L)
                    vm?.clearBanner()
                }
                !state.statusMessage.isNullOrBlank() -> {
                    kotlinx.coroutines.delay(1_000L)
                    vm?.clearBanner()
                }
            }
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .elasticListOverscroll()
                .imePadding(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 84.dp),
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
                item {
                    Surface(
                        color = SarthiColors.DangerBg,
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, SarthiColors.DangerText.copy(alpha = 0.25f)),
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(start = 12.dp, end = 4.dp, top = 6.dp, bottom = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                text = state.errorMessage,
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.DangerText,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(
                                onClick = onRefresh,
                                modifier = Modifier.heightIn(min = 48.dp),
                            ) {
                                Text("Retry", color = SarthiColors.DangerText, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }

            if (student == null) {
                item {
                    EmptyStateCard(
                        icon = Icons.Outlined.Dashboard,
                        title = "Getting your profile ready",
                        message = "Your details will appear in just a moment. Pull down or tap retry if it takes longer.",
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
                                        contentDescription = null,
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
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Text(
                                            text = "Guardian: ${student.guardianName}",
                                            style = MaterialTheme.typography.titleSmall,
                                            color = SarthiColors.Navy,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f, fill = false),
                                        )
                                        if (student.enrollmentType.equals("coaching", ignoreCase = true)) {
                                            StatusPill("Coaching", SarthiColors.CoachingBg, SarthiColors.CoachingText)
                                        }
                                    }
                                    Text(
                                        text = student.guardianPhone,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkMuted,
                                    )
                                    val metaParts = listOfNotNull(
                                        student.dateOfBirth?.takeIf { it.isNotBlank() }?.let { "DOB: $it" },
                                        student.address?.takeIf { it.isNotBlank() }?.let { "Addr: $it" },
                                    )
                                    if (metaParts.isNotEmpty()) {
                                        Text(
                                            text = metaParts.joinToString(" · "),
                                            style = MaterialTheme.typography.labelSmall,
                                            color = SarthiColors.InkSubtle,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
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
                        Surface(
                            color = if (student.parentalConsent) SarthiColors.SuccessBg else SarthiColors.SurfaceWhite,
                            shape = MaterialTheme.shapes.medium,
                            border = BorderStroke(
                                1.dp,
                                if (student.parentalConsent) SarthiColors.SuccessText.copy(alpha = 0.3f) else SarthiColors.Border,
                            ),
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (student.parentalConsent) Color.White else SarthiColors.SurfaceSubtle,
                                    modifier = Modifier.size(38.dp),
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = if (student.parentalConsent) Icons.Outlined.VerifiedUser else Icons.Outlined.Lock,
                                            contentDescription = null,
                                            tint = if (student.parentalConsent) SarthiColors.SuccessText else SarthiColors.Navy,
                                            modifier = Modifier.size(20.dp),
                                        )
                                    }
                                }
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        Text(
                                            text = "DPDP Photo Consent",
                                            style = MaterialTheme.typography.titleSmall,
                                            color = if (student.parentalConsent) SarthiColors.SuccessText else SarthiColors.Navy,
                                        )
                                        StatusPill(
                                            text = if (student.parentalConsent) "Granted" else "Private",
                                            containerColor = if (student.parentalConsent) Color.White else SarthiColors.SurfaceSubtle,
                                            contentColor = if (student.parentalConsent) SarthiColors.SuccessText else SarthiColors.InkMuted,
                                        )
                                    }
                                    Text(
                                        text = if (student.parentalConsent) {
                                            "Parental consent is on record. Your name and photo may appear on the school honour roll and campus highlights."
                                        } else {
                                            "Your photo stays private to your family portal and will not appear on public banners or the campus gallery."
                                        },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = if (student.parentalConsent) SarthiColors.SuccessText.copy(alpha = 0.9f) else SarthiColors.InkMuted,
                                    )
                                }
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
                        Surface(
                            color = if (student.parentalConsent) SarthiColors.SuccessBg else SarthiColors.SurfaceWhite,
                            shape = MaterialTheme.shapes.medium,
                            border = BorderStroke(
                                1.dp,
                                if (student.parentalConsent) SarthiColors.SuccessText.copy(alpha = 0.3f) else SarthiColors.Border,
                            ),
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = if (student.parentalConsent) Color.White else SarthiColors.SurfaceSubtle,
                                    modifier = Modifier.size(38.dp),
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = if (student.parentalConsent) Icons.Outlined.VerifiedUser else Icons.Outlined.Lock,
                                            contentDescription = null,
                                            tint = if (student.parentalConsent) SarthiColors.SuccessText else SarthiColors.Navy,
                                            modifier = Modifier.size(20.dp),
                                        )
                                    }
                                }
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        Text(
                                            text = "DPDP Photo Consent",
                                            style = MaterialTheme.typography.titleSmall,
                                            color = if (student.parentalConsent) SarthiColors.SuccessText else SarthiColors.Navy,
                                        )
                                        StatusPill(
                                            text = if (student.parentalConsent) "Granted" else "Private",
                                            containerColor = if (student.parentalConsent) Color.White else SarthiColors.SurfaceSubtle,
                                            contentColor = if (student.parentalConsent) SarthiColors.SuccessText else SarthiColors.InkMuted,
                                        )
                                    }
                                    Text(
                                        text = if (student.parentalConsent) {
                                            "Parental consent is on record. Your name and photo may appear on the school honour roll and campus highlights."
                                        } else {
                                            "Your photo stays private to your family portal and will not appear on public banners or the campus gallery."
                                        },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = if (student.parentalConsent) SarthiColors.SuccessText.copy(alpha = 0.9f) else SarthiColors.InkMuted,
                                    )
                                }
                            }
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
                                label = "Smart Card",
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
                                    Text(
                                        "You're all caught up — no new notices for your class right now.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkSubtle,
                                    )
                                } else {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        StatusPill(noticeAudienceLabel(latest, portal.sectionsEnabled != false), SarthiColors.Navy.copy(alpha = 0.08f), SarthiColors.Navy)
                                        Text(latest.scheduledAt, style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont), color = SarthiColors.InkSubtle)
                                    }
                                    Text(latest.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Ink)
                                    Text(latest.body, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted, maxLines = 3, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                    item {
                        val presentToday = todayRow?.status == "PRESENT" || todayRow?.status == "LATE"
                        Surface(
                            color = if (presentToday) SarthiColors.SuccessBg else SarthiColors.SurfaceWhite,
                            shape = MaterialTheme.shapes.medium,
                            border = BorderStroke(
                                1.dp,
                                if (presentToday) SarthiColors.SuccessText.copy(alpha = 0.3f) else SarthiColors.Border,
                            ),
                        ) {
                            Column(
                                modifier = Modifier.fillMaxWidth().padding(14.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        text = "Today's Attendance ($todayKey)",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = if (presentToday) SarthiColors.SuccessText else SarthiColors.Navy,
                                    )
                                    TextButton(onClick = { selectedTab = 2 }) {
                                        Text("Full Report")
                                    }
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = if (presentToday) {
                                                "Tap-In: ${com.successsarthi.app.ui.components.formatIstClockShort(todayRow?.tapInMs)}  ·  Tap-Out: ${com.successsarthi.app.ui.components.formatIstClockShort(todayRow?.tapOutMs)}"
                                            } else {
                                                "Not tapped in yet today."
                                            },
                                            style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                            color = if (presentToday) SarthiColors.SuccessText else SarthiColors.InkMuted,
                                        )
                                    }
                                    StatusPill(
                                        text = if (presentToday) todayRow?.status ?: "PRESENT" else "NOT MARKED",
                                        containerColor = if (todayRow?.status == "LATE") SarthiColors.WarningBg else if (presentToday) Color.White else SarthiColors.SurfaceSubtle,
                                        contentColor = if (todayRow?.status == "LATE") SarthiColors.WarningText else if (presentToday) SarthiColors.SuccessText else SarthiColors.InkMuted,
                                    )
                                }
                            }
                        }
                    }
                    item {
                        StudentMarksheetCard(
                            student = student,
                            schoolName = schoolName,
                            showAchievements = true,
                            sectionsEnabled = portal.sectionsEnabled != false,
                        )
                    }
                }
                1 -> {
                    fun openAttachment(att: AcademicAttachment) {
                        val attKey = att.key.ifBlank { att.url }
                        attachmentError = null
                        if (att.key.isNotBlank() && vm != null) {
                            openingAttachmentKey = attKey
                            scope.launch {
                                val res = vm.presignDownloadUrl(att.key)
                                openingAttachmentKey = null
                                res.onSuccess { signedUrl ->
                                    runCatching {
                                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(signedUrl)))
                                    }.onFailure {
                                        attachmentError = "No viewer app found to open ${att.name.ifBlank { "file" }}."
                                    }
                                }.onFailure { err ->
                                    if (att.url.startsWith("http")) {
                                        runCatching {
                                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(att.url)))
                                        }.onFailure {
                                            attachmentError = err.message ?: "Unable to open attachment."
                                        }
                                    } else {
                                        attachmentError = err.message ?: "Unable to download attachment."
                                    }
                                }
                            }
                        } else if (att.url.startsWith("http")) {
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(att.url)))
                            }.onFailure {
                                attachmentError = "Unable to open attachment link."
                            }
                        } else {
                            attachmentError = "Attachment download key is missing."
                        }
                    }

                    item {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            item {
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
                            }
                            item {
                                FilterChip(
                                    selected = marksSubTab == 1,
                                    onClick = { marksSubTab = 1 },
                                    label = { Text("Homework (${homeworkItems.size})") },
                                    leadingIcon = { Icon(Icons.Outlined.MenuBook, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = SarthiColors.Navy,
                                        selectedLabelColor = Color.White,
                                        selectedLeadingIconColor = Color.White,
                                    ),
                                )
                            }
                            item {
                                FilterChip(
                                    selected = marksSubTab == 2,
                                    onClick = { marksSubTab = 2 },
                                    label = { Text("Timetables & Exams ($otherAcademicCount)") },
                                    leadingIcon = { Icon(Icons.Outlined.Book, contentDescription = null, modifier = Modifier.size(16.dp)) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = SarthiColors.Navy,
                                        selectedLabelColor = Color.White,
                                        selectedLeadingIconColor = Color.White,
                                    ),
                                )
                            }
                        }
                    }
                    if (!attachmentError.isNullOrBlank()) {
                        item { InlineNoticeBanner(attachmentError!!, isError = true) }
                    }
                    if (marksSubTab == 0) {
                        item {
                            StudentMarksheetCard(
                                student = student,
                                schoolName = schoolName,
                                showAchievements = true,
                                sectionsEnabled = portal.sectionsEnabled != false,
                            )
                        }
                    } else if (marksSubTab == 1) {
                        if (homeworkItems.isEmpty()) {
                            item {
                                EmptyStateCard(
                                    icon = Icons.Outlined.MenuBook,
                                    title = "You're all caught up",
                                    message = "No homework is pending right now. New instructions, due dates, and worksheets will appear here.",
                                )
                            }
                        } else {
                            items(homeworkItems, key = { it.id }) { ac ->
                                StudentAcademicItemCard(
                                    item = ac,
                                    todayDateKey = todayKey,
                                    openingKey = openingAttachmentKey,
                                    onClickAttachment = ::openAttachment,
                                )
                            }
                        }
                    } else {
                        if (classTimetableItems.isEmpty() && examTimetableItems.isEmpty()) {
                            item {
                                EmptyStateCard(
                                    icon = Icons.Outlined.Book,
                                    title = "Nothing scheduled yet",
                                    message = "Class timetables and examination timetables will appear here as soon as they're published.",
                                )
                            }
                        } else {
                            item(key = "section_class_timetable_header") {
                                Text(
                                    text = "Class Timetable (${classTimetableItems.size})",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = SarthiColors.Navy,
                                )
                            }
                            if (classTimetableItems.isEmpty()) {
                                item(key = "section_class_timetable_empty") {
                                    Text(
                                        text = "No class timetable published yet.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkSubtle,
                                    )
                                }
                            } else {
                                items(classTimetableItems, key = { "tt_${it.id}" }) { ac ->
                                    StudentAcademicItemCard(
                                        item = ac,
                                        todayDateKey = todayKey,
                                        openingKey = openingAttachmentKey,
                                        onClickAttachment = ::openAttachment,
                                    )
                                }
                            }
                            item(key = "section_exam_timetable_header") {
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "Examination Timetable (${examTimetableItems.size})",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = SarthiColors.Navy,
                                )
                            }
                            if (examTimetableItems.isEmpty()) {
                                item(key = "section_exam_timetable_empty") {
                                    Text(
                                        text = "No examination timetable published yet.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkSubtle,
                                    )
                                }
                            } else {
                                items(examTimetableItems, key = { "ex_${it.id}" }) { ac ->
                                    StudentAcademicItemCard(
                                        item = ac,
                                        todayDateKey = todayKey,
                                        openingKey = openingAttachmentKey,
                                        onClickAttachment = ::openAttachment,
                                    )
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
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    "Student Smart Attendance Card",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = Color.White,
                                )
                                Text(
                                    text = if (!student.cardUid.isNullOrBlank()) {
                                        "Linked Card Number: ${student.cardUid}"
                                    } else {
                                        "Linked Card Code: ${student.cardCode.ifBlank { "Not Assigned" }}"
                                    },
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.Gold,
                                )
                                Text(
                                    "Tap your school smart ID card at the school gate or with your teacher to mark daily attendance.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Color.White.copy(alpha = 0.85f),
                                )
                            }
                        }
                    }
                    item { AttendanceSummaryRow(attendanceSummary) }
                    item {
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
                                    Column {
                                        Text("Daily Attendance History", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                                        Text("Tap-In marks Present · Tap-Out is optional", style = MaterialTheme.typography.labelSmall, color = SarthiColors.InkSubtle)
                                    }
                                    StatusPill("$absentDaysCount Absent", SarthiColors.DangerBg, SarthiColors.DangerText)
                                }
                                HorizontalDivider(color = SarthiColors.Border)
                                if (dailyRows.isEmpty()) {
                                    EmptyStateCard(
                                        icon = Icons.Outlined.Nfc,
                                        title = "No attendance records yet",
                                        message = "You're all set — once you tap your smart ID card at school, your daily check-in history will show up right here.",
                                        modifier = Modifier.padding(14.dp),
                                    )
                                } else {
                                    dailyRows.forEachIndexed { idx, row ->
                                        val (bg, fg) = when (row.status) {
                                            "PRESENT" -> SarthiColors.SuccessBg to SarthiColors.SuccessText
                                            "LATE" -> SarthiColors.WarningBg to SarthiColors.WarningText
                                            else -> SarthiColors.DangerBg to SarthiColors.DangerText
                                        }
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(horizontal = 14.dp, vertical = 10.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                Text(
                                                    text = com.successsarthi.app.ui.components.formatIstDatePretty(row.dateKey) + if (row.dateKey == todayKey) " · Today" else "",
                                                    style = MaterialTheme.typography.labelLarge,
                                                    color = SarthiColors.Navy,
                                                )
                                                Text(
                                                    text = if (row.status == "ABSENT") {
                                                        "No tap-in recorded"
                                                    } else {
                                                        "In: ${com.successsarthi.app.ui.components.formatIstClockShort(row.tapInMs)}  ·  Out: ${com.successsarthi.app.ui.components.formatIstClockShort(row.tapOutMs)}"
                                                    },
                                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                                    color = SarthiColors.InkMuted,
                                                )
                                            }
                                            StatusPill(row.status, bg, fg)
                                        }
                                        if (idx < dailyRows.lastIndex) {
                                            HorizontalDivider(color = SarthiColors.Border)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (sortedAttendance.isNotEmpty()) {
                        item {
                            Text("Recent Card Scans (${sortedAttendance.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                        }
                        items(sortedAttendance.take(20), key = { it.id }) { evt ->
                            AttendanceHistoryCard(evt)
                        }
                    }
                }
                3 -> {
                    studentFeesTabItems(
                        state = state,
                        student = student,
                        sortedBills = sortedBills,
                        totalPaidLegacy = totalPaid,
                        vm = vm,
                    )
                }
                4 -> {
                    if (sortedNotices.isEmpty()) {
                        item {
                            EmptyStateCard(
                                icon = Icons.Outlined.Campaign,
                                title = "You're all caught up",
                                message = "There are no new announcements for your class right now. Check back anytime for school updates.",
                            )
                        }
                    } else {
                        items(sortedNotices, key = { it.id }) { n ->
                            StudentNoticeCard(n, portal.sectionsEnabled != false)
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
        BackToTopButton(
            listState = listState,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .imePadding()
                .padding(end = 16.dp, bottom = 16.dp),
        )
        }
    }

    if (showSignOutDialog) {
        SarthiConfirmBottomSheet(
            title = "Sign Out?",
            message = "You will need to sign in again to view the Student & Parent Portal.",
            confirmLabel = "Sign Out",
            isDestructive = true,
            onConfirm = {
                showSignOutDialog = false
                onSignOut()
            },
            onDismiss = { showSignOutDialog = false },
        )
    }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StudentAcademicItemCard(
    item: AcademicItem,
    todayDateKey: String,
    openingKey: String?,
    onClickAttachment: (AcademicAttachment) -> Unit,
) {
    val isPastDue = item.kind.equals("homework", ignoreCase = true) &&
        com.successsarthi.app.data.model.isAcademicPastDue(item.dueDate, todayDateKey)
    val kindLabel = when (item.kind.lowercase(Locale.US)) {
        "timetable" -> "CLASS TIMETABLE"
        "exam" -> "EXAM TIMETABLE"
        else -> "HOMEWORK"
    }
    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                FlowRow(
                    modifier = Modifier.weight(1f).padding(end = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    StatusPill(kindLabel, SarthiColors.GoldSoft, SarthiColors.GoldDark)
                    if (isPastDue) {
                        StatusPill("Past Due", SarthiColors.DangerBg, SarthiColors.DangerText)
                    }
                    if (item.dueDate.isNotBlank()) {
                        StatusPill(
                            "Due ${item.dueDate}",
                            if (isPastDue) SarthiColors.DangerBg else SarthiColors.WarningBg,
                            if (isPastDue) SarthiColors.DangerText else SarthiColors.WarningText,
                        )
                    }
                }
                Text(
                    item.dateOrSlot,
                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                    color = SarthiColors.InkSubtle,
                )
            }
            Text(item.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
            Text("${item.subject} · ${item.teacherName}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
            if (item.description.isNotBlank()) {
                Text(
                    text = item.description,
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.Ink,
                )
            }
            if (item.tableColumns.isNotEmpty() && item.tableRows.isNotEmpty()) {
                HorizontalDivider(color = SarthiColors.Border)
                Text(
                    text = "Schedule Table",
                    style = MaterialTheme.typography.labelMedium,
                    color = SarthiColors.Navy,
                )
                AcademicSpreadsheetTable(
                    columns = item.tableColumns,
                    rows = item.tableRows,
                )
            }
            if (item.attachments.isNotEmpty()) {
                HorizontalDivider(color = SarthiColors.Border)
                Text(
                    text = "Attachments (${item.attachments.size})",
                    style = MaterialTheme.typography.labelMedium,
                    color = SarthiColors.Navy,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    item.attachments.forEach { att ->
                        val attKey = att.key.ifBlank { att.url }
                        val isBusy = openingKey == attKey
                        AssistChip(
                            onClick = { if (!isBusy) onClickAttachment(att) },
                            label = {
                                Text(
                                    text = att.name.ifBlank { att.key.substringAfterLast('/').ifBlank { "Open File" } },
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            },
                            leadingIcon = {
                                if (isBusy) {
                                    CircularProgressIndicator(strokeWidth = 2.dp, color = SarthiColors.Navy, modifier = Modifier.size(16.dp))
                                } else {
                                    Icon(Icons.Outlined.AttachFile, contentDescription = null, modifier = Modifier.size(16.dp))
                                }
                            },
                            trailingIcon = {
                                Icon(Icons.Outlined.Download, contentDescription = null, modifier = Modifier.size(15.dp))
                            },
                        )
                    }
                }
            }
        }
    }
}
