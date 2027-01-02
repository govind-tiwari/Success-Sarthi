package com.successsarthi.app.ui.screens

import android.app.Activity
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.Contactless
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.MoreVert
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
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.successsarthi.app.R
import com.successsarthi.app.data.model.BillLineItem
import com.successsarthi.app.data.model.FeeBill
import com.successsarthi.app.data.model.AdmissionRecord
import com.successsarthi.app.data.model.AssignableRole
import com.successsarthi.app.data.model.Permissions
import com.successsarthi.app.data.model.PortalModuleKey
import com.successsarthi.app.data.model.PublicContentItem
import com.successsarthi.app.data.model.SchoolClass
import com.successsarthi.app.data.model.SchoolSettings
import com.successsarthi.app.data.model.StaffRecord
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.data.model.SubmitMarksRequest
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.reader.NfcHardwareStatus
import com.successsarthi.app.nfc.reader.NfcReaderManager
import com.successsarthi.app.notifications.NotificationBellButton
import com.successsarthi.app.ui.components.AttendanceResultCard
import com.successsarthi.app.ui.components.BrandCrest
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.KpiCard
import com.successsarthi.app.ui.components.LocalSchoolLogoUrl
import com.successsarthi.app.ui.components.OfflineNoticeBanner
import com.successsarthi.app.ui.components.PortalSkeletonScreen
import com.successsarthi.app.ui.components.SchoolLogoLoader
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.formatInr
import com.successsarthi.app.ui.components.BackToTopButton
import com.successsarthi.app.ui.components.GlidingSegmentedTabs
import com.successsarthi.app.ui.components.SarthiConfirmBottomSheet
import com.successsarthi.app.ui.components.cardOriginTransition
import com.successsarthi.app.ui.components.elasticListOverscroll
import com.successsarthi.app.ui.components.leftEdgeSwipeBack
import com.successsarthi.app.ui.components.rememberSarthiHaptics
import com.successsarthi.app.ui.components.rememberSarthiViewModel
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors

@Composable
fun StaffErpScreen(
    state: SarthiUiState,
    readerManager: NfcReaderManager?,
    onRefresh: () -> Unit,
    onOpenNotifications: () -> Unit,
    onConsumeDeepLink: () -> Unit,
    onBackHome: () -> Unit,
    onSignOut: () -> Unit,
    onOpenNfcReaderMode: () -> Unit,
    onGlobalNfcCardRead: (CardReadResult) -> Unit,
    onToggleVoiceAlerts: () -> Unit = {},
    onTestVoiceAlert: () -> Unit = {},
    onDismissAttendancePopup: () -> Unit,
    onRecordNfcTap: (cardCode: String, eventType: String) -> Unit,
    onUpdateAdmissionStatus: (AdmissionRecord, String) -> Unit,
    onAddStudent: (
        name: String,
        className: String,
        section: String,
        guardian: String,
        phone: String,
        cardCode: String,
        cardUid: String,
        cardStatus: String,
        photoUrl: String?,
        parentalConsent: Boolean,
        enrollmentType: String,
        customStudentId: String,
        customRollNo: String,
        dateOfBirth: String,
        address: String,
        onResult: (Boolean) -> Unit,
    ) -> Unit,
    onUpdateStudent: (StudentRecord, onResult: (Boolean) -> Unit) -> Unit,
    onSaveClass: (SchoolClass, onResult: (Boolean) -> Unit) -> Unit,
    onSaveStaff: (StaffRecord, onResult: (Boolean) -> Unit) -> Unit,
    onResetStudentPassword: (StudentRecord) -> Unit,
    onCreateQuickBill: (
        StudentRecord,
        items: List<BillLineItem>,
        discount: Double,
        lateFee: Double,
        mode: String,
        status: String,
        manualReference: String,
        idempotencyKey: String,
        onResult: (FeeBill?) -> Unit,
    ) -> Unit,
    onPublishNotice: (title: String, body: String, audience: String, target: String, channel: String, status: String, scheduledAt: String, existingId: String?, onResult: (Boolean) -> Unit) -> Unit,
    onPublishAcademic: (kind: String, className: String, section: String, subject: String, title: String, slot: String, onResult: (Boolean) -> Unit) -> Unit,
    onSubmitExamMarks: (SubmitMarksRequest, onResult: (Boolean) -> Unit) -> Unit,
    onUpsertContentItem: (PublicContentItem, onResult: (Boolean) -> Unit) -> Unit,
    onDeleteContentItem: (String) -> Unit,
    onUpdateUserRole: (targetUserId: String, role: String, approvalStatus: String) -> Unit,
    onSaveSettings: (SchoolSettings, onResult: (Boolean) -> Unit) -> Unit,
    onPingHealth: () -> Unit,
) {
    val staff = state.staffSession
    val role = staff?.role
    val approval = staff?.approvalStatus
    val isApprovedSuperAdmin = remember(role, approval) {
        Permissions.isSuperAdmin(role) && Permissions.isApproved(approval)
    }

    // Owner role-preview: state lives in the ViewModel so every mutation
    // path is write-guarded while previewing, not just this screen. Only an
    // approved owner can preview another school role; preview is read-only
    // and never changes the server-side token role.
    val previewRole = state.previewRole
    val canPreviewRoles = Permissions.isOwner(role) && Permissions.isApproved(approval) && !Permissions.isSuperAdmin(role)
    val effectiveRole = if (canPreviewRoles && previewRole != null) previewRole else role
    val effectiveApproval = if (canPreviewRoles && previewRole != null) "approved" else approval
    val isReadOnlyPreview = canPreviewRoles && previewRole != null && !Permissions.isOwner(previewRole)
    fun canWritePreviewAware(collection: String): Boolean =
        !isReadOnlyPreview && Permissions.canWriteCollection(effectiveRole, effectiveApproval, collection)

    // Strict Super Admin separation: approved super admins ONLY see the Developer Control Plane.
    if (isApprovedSuperAdmin) {
        LaunchedEffect(state.pendingDeepLinkRoute) {
            if (state.pendingDeepLinkRoute != null) onConsumeDeepLink()
        }
        val devIdToken = staff?.idToken
        if (!devIdToken.isNullOrBlank()) {
            DeveloperControlPlaneScreen(
                apiBaseUrl = state.envConfig.apiBaseUrl,
                buildEnvironment = state.envConfig.appEnv.wireValue,
                idToken = devIdToken,
                onClose = onBackHome,
                onSignOut = onSignOut,
            )
        } else {
            Surface(
                color = SarthiColors.NavyDeep,
                modifier = Modifier.fillMaxSize(),
            ) {
                Box(
                    modifier = Modifier.fillMaxSize().padding(24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(
                            text = "Developer session expired",
                            style = MaterialTheme.typography.titleMedium,
                            color = Color.White,
                        )
                        Text(
                            text = "Please sign in again to access the Developer Control Plane.",
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.75f),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            OutlinedButton(onClick = onBackHome) {
                                Text("Home", color = Color.White)
                            }
                            Button(onClick = onSignOut) {
                                Text("Sign Out")
                            }
                        }
                    }
                }
            }
        }
        return
    }

    val allowedModules = remember(effectiveRole, effectiveApproval) {
        PortalModuleKey.entries.filter {
            it != PortalModuleKey.DEVELOPER &&
                it != PortalModuleKey.OPERATIONS &&
                Permissions.canAccessModule(effectiveRole, effectiveApproval, it)
        }
    }
    var activeModule by androidx.compose.runtime.saveable.rememberSaveable(allowedModules) {
        mutableStateOf(allowedModules.firstOrNull() ?: PortalModuleKey.OVERVIEW)
    }
    LaunchedEffect(state.pendingDeepLinkRoute, allowedModules) {
        val raw = state.pendingDeepLinkRoute?.trim()?.lowercase() ?: return@LaunchedEffect
        val mapped = when (raw) {
            "attendance" -> PortalModuleKey.ATTENDANCE
            "marks", "academics" -> PortalModuleKey.ACADEMICS
            "notices", "holidays" -> PortalModuleKey.NOTICES
            "fees", "billing" -> PortalModuleKey.BILLING
            "people", "admissions", "students" -> PortalModuleKey.PEOPLE
            "operations", "inventory" -> PortalModuleKey.CMS
            "audit", "users", "security" -> PortalModuleKey.AUDIT
            "cms" -> PortalModuleKey.CMS
            "settings" -> PortalModuleKey.SETTINGS
            else -> PortalModuleKey.OVERVIEW
        }
        if (mapped in allowedModules) {
            activeModule = mapped
        }
        onConsumeDeepLink()
    }
    val vm = rememberSarthiViewModel()
    // While previewing, show only the collections that role would receive
    // from the server snapshot (mirrored client-side in the ViewModel).
    val snapshot = remember(state.erpSnapshot, state.previewRole) {
        state.erpSnapshot?.let { vm?.filteredSnapshotForPreview(it) ?: it }
    }
    val context = LocalContext.current
    val activity = context as? Activity
    LaunchedEffect(Unit) {
        vm?.ensureConnectivityObserver(context.applicationContext)
        vm?.warmupBackend()
    }
    val activeLogoUrl = snapshot?.settings?.schoolLogoUrl ?: state.publicSettings.schoolLogoUrl
    val activeSchoolName = snapshot?.settings?.schoolName?.ifBlank { null }
        ?: state.publicSettings.schoolName.ifBlank { "Success Sarthi ERP" }
    val lifecycleOwner = LocalLifecycleOwner.current
    val canScanAttendance = remember(effectiveRole, effectiveApproval, isReadOnlyPreview) {
        !isReadOnlyPreview &&
            Permissions.canAccessModule(effectiveRole, effectiveApproval, PortalModuleKey.ATTENDANCE)
    }
    var nfcReady by remember { mutableStateOf(false) }
    var registrationScanCallback by remember { mutableStateOf<((CardReadResult) -> Unit)?>(null) }
    var overflowMenuOpen by remember { mutableStateOf(false) }
    var showSignOutDialog by remember { mutableStateOf(false) }
    val latestRegistrationCallback by rememberUpdatedState(registrationScanCallback)
    val latestGlobalTapHandler by rememberUpdatedState(onGlobalNfcCardRead)
    val allowUidFallback = !state.envConfig.isProduction

    // Single-owner lifecycle-aware RFID/NFC Reader Mode across all Admin/Staff screens.
    // Routes taps to student registration ONLY while "Tap NFC to Register" is active;
    // otherwise marks attendance immediately and displays the confirmation popup.
    DisposableEffect(lifecycleOwner, activity, readerManager, canScanAttendance, allowUidFallback) {
        fun startAdminReader() {
            if (activity == null || readerManager == null || !canScanAttendance) {
                nfcReady = false
                return
            }
            val hw = readerManager.getHardwareStatus()
            nfcReady = if (hw == NfcHardwareStatus.AVAILABLE_ENABLED) {
                readerManager.startReaderMode(
                    activity = activity,
                    allowDevUidFallback = allowUidFallback,
                ) { result ->
                    val regCb = latestRegistrationCallback
                    if (regCb != null) {
                        regCb(result)
                    } else {
                        latestGlobalTapHandler(result)
                    }
                }
            } else {
                false
            }
        }

        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> {
                    startAdminReader()
                    vm?.refreshActiveSessionSilently()
                }
                Lifecycle.Event.ON_PAUSE, Lifecycle.Event.ON_STOP -> {
                    if (activity != null && readerManager != null) {
                        readerManager.stopReaderMode(activity)
                    }
                    nfcReady = false
                }
                else -> Unit
            }
        }

        lifecycleOwner.lifecycle.addObserver(observer)
        if (lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
            startAdminReader()
        }

        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            if (activity != null && readerManager != null) {
                readerManager.stopReaderMode(activity)
            }
            nfcReady = false
        }
    }

    val listStates = remember { mutableStateMapOf<PortalModuleKey, LazyListState>() }
    val activeListState = listStates.getOrPut(activeModule) { LazyListState() }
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
                                .padding(start = 16.dp, end = 4.dp, top = 10.dp, bottom = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = Color.Transparent,
                                modifier = Modifier.size(36.dp).clip(RoundedCornerShape(8.dp)),
                            ) {
                                SmartSchoolImage(
                                    url = activeLogoUrl,
                                    contentDescription = activeSchoolName,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize(),
                                ) {
                                    BrandCrest(sizeDp = 36)
                                }
                            }
                            Spacer(modifier = Modifier.width(10.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        text = activeSchoolName,
                                        style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                                        color = SarthiColors.Navy,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f, fill = false),
                                    )
                                    if (canScanAttendance && nfcReady) {
                                        val hasApprovedReader = state.availableReaders.any { it.approved } ||
                                            snapshot?.readers?.any { it.approved } == true
                                        StatusPill(
                                            text = when {
                                                registrationScanCallback != null -> "Link Card"
                                                hasApprovedReader -> "Scanner On"
                                                else -> "Setup Reader"
                                            },
                                            containerColor = when {
                                                registrationScanCallback != null -> SarthiColors.GoldSoft
                                                hasApprovedReader -> SarthiColors.SuccessBg
                                                else -> SarthiColors.WarningBg
                                            },
                                            contentColor = when {
                                                registrationScanCallback != null -> SarthiColors.GoldDark
                                                hasApprovedReader -> SarthiColors.SuccessText
                                                else -> SarthiColors.WarningText
                                            },
                                        )
                                    }
                                }
                                Text(
                                    text = "${staff?.displayName ?: "Staff"} · ${if (isReadOnlyPreview) "Previewing ${Permissions.roleDisplayLabel(effectiveRole)} (read-only)" else Permissions.roleDisplayLabel(role)}",
                                    style = MaterialTheme.typography.labelMedium,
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
                                if (canPreviewRoles) {
                                    AssignableRole.entries.forEach { previewOption ->
                                        DropdownMenuItem(
                                            text = {
                                                Text(
                                                    if (previewOption == AssignableRole.OWNER) {
                                                        "Exit role preview"
                                                    } else {
                                                        "Preview as ${previewOption.label}"
                                                    }
                                                )
                                            },
                                            onClick = {
                                                overflowMenuOpen = false
                                                vm?.setPreviewRole(if (previewOption == AssignableRole.OWNER) null else previewOption.wireValue)
                                            },
                                        )
                                    }
                                }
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

                    // Role-gated module tabs with gliding highlight pill
                    val activeModuleIdx = allowedModules.indexOf(activeModule).coerceAtLeast(0)
                    GlidingSegmentedTabs(
                        tabs = allowedModules.map { it.label },
                        selectedIndex = activeModuleIdx,
                        onSelect = { idx ->
                            allowedModules.getOrNull(idx)?.let { activeModule = it }
                        },
                        scrollable = true,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                    )
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        },
    ) { padding ->
        if (state.isRefreshing && snapshot == null) {
            PortalSkeletonScreen(
                showHero = false,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(padding),
            )
            return@Scaffold
        }

        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
        AnimatedContent(
            targetState = activeModule,
            transitionSpec = { cardOriginTransition() },
            label = "staff_module_transition",
        ) { currentMod ->
        val currentListState = listStates.getOrPut(currentMod) { LazyListState() }
        LazyColumn(
            state = currentListState,
            modifier = Modifier
                .fillMaxSize()
                .elasticListOverscroll()
                .windowInsetsPadding(WindowInsets.navigationBars)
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
            if (isReadOnlyPreview) {
                item {
                    InlineNoticeBanner(
                        message = "Role preview (read-only): you are viewing only the data ${Permissions.roleDisplayLabel(effectiveRole)} would receive. All changes, NFC taps and uploads are blocked. Use Exit role preview from the top menu to make changes as Owner.",
                        isError = false,
                    )
                }
            }

            if (snapshot == null) {
                item {
                    InlineNoticeBanner(
                        message = if (state.envConfig.isProduction && !state.envConfig.usesSharedApiRoutes) {
                            "Live ERP data is unavailable in legacy AppSync mode. Rebuild with BACKEND_PROVIDER=postgres."
                        } else {
                            "Unable to load school workspace. Tap refresh to retry."
                        },
                        isError = true,
                    )
                }
                return@LazyColumn
            }

            when (currentMod) {
                PortalModuleKey.OVERVIEW -> {
                    val paidTotal = snapshot.bills.filter { it.status == "paid" }.sumOf { it.total }
                    val pendingAdm = snapshot.admissions.count { it.status == "pending" }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            KpiCard("Students", "${snapshot.students.size}", SarthiColors.Navy, "${snapshot.classes.size} classes", Modifier.weight(1f))
                            if (PortalModuleKey.PEOPLE in allowedModules) {
                                KpiCard("Pending Admissions", "$pendingAdm", SarthiColors.GoldDark, "${snapshot.admissions.size} total", Modifier.weight(1f))
                            }
                        }
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (PortalModuleKey.BILLING in allowedModules) {
                                KpiCard("Fee Collected", formatInr(paidTotal), SarthiColors.SuccessText, "${snapshot.bills.size} bills", Modifier.weight(1f))
                            }
                            if (PortalModuleKey.ATTENDANCE in allowedModules) {
                                KpiCard("Card Scans", "${snapshot.attendance.size}", SarthiColors.Navy, "${snapshot.readers.size} scanners", Modifier.weight(1f))
                            }
                        }
                    }
                    item {
                        Surface(
                            color = SarthiColors.SurfaceWhite,
                            shape = MaterialTheme.shapes.medium,
                            border = BorderStroke(1.dp, SarthiColors.Border),
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Smart Card Attendance", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                                Text(
                                    text = "$activeSchoolName · ${if (isReadOnlyPreview) "Previewing ${Permissions.roleDisplayLabel(effectiveRole)} (read-only)" else Permissions.roleDisplayLabel(role)}",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = SarthiColors.InkMuted,
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                if (canScanAttendance) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        modifier = Modifier.padding(bottom = 4.dp),
                                    ) {
                                        Icon(
                                            Icons.Outlined.Contactless,
                                            contentDescription = null,
                                            tint = if (nfcReady) SarthiColors.SuccessText else SarthiColors.InkSubtle,
                                            modifier = Modifier.size(18.dp),
                                        )
                                        Text(
                                            text = if (nfcReady) {
                                                "Smart card scanner is active — tap any student card anytime to mark attendance."
                                            } else {
                                                "Turn on NFC in phone settings to scan student smart cards here."
                                            },
                                            style = MaterialTheme.typography.bodySmall,
                                            color = if (nfcReady) SarthiColors.SuccessText else SarthiColors.InkMuted,
                                        )
                                    }
                                    Button(
                                        onClick = onOpenNfcReaderMode,
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = SarthiColors.Navy,
                                            contentColor = Color.White,
                                        ),
                                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                    ) {
                                        Text("Open Smart Card Scanner")
                                    }
                                }
                            }
                        }
                    }
                }
                PortalModuleKey.PEOPLE -> {
                    item {
                        PeopleAndAdmissionsModule(
                            snapshot = snapshot,
                            busyKeys = state.busyKeys,
                            canWriteStudents = canWritePreviewAware("students"),
                            canWriteClasses = canWritePreviewAware("classes"),
                            canWriteStaff = canWritePreviewAware("staff"),
                            canResetPasswords = canWritePreviewAware("students"),
                            lastScannedNfcCode = state.lastScannedNfcCode,
                            readerManager = readerManager,
                            onRegistrationScanChanged = { cb -> registrationScanCallback = cb },
                            onUpdateAdmissionStatus = onUpdateAdmissionStatus,
                            onAddStudent = onAddStudent,
                            onUpdateStudent = onUpdateStudent,
                            onSaveClass = onSaveClass,
                            onSaveStaff = onSaveStaff,
                            onResetStudentPassword = onResetStudentPassword,
                            onSaveSettings = if (isReadOnlyPreview) { _, cb -> cb(false) } else onSaveSettings,
                        )
                    }
                }
                PortalModuleKey.ATTENDANCE -> {
                    item {
                        val canManageReaders = canWritePreviewAware("readers")
                        NfcAttendanceModule(
                            snapshot = snapshot,
                            readers = state.availableReaders.ifEmpty { snapshot.readers },
                            selectedReaderId = state.selectedReaderId,
                            lastScannedCode = state.lastScannedNfcCode,
                            lastAttendanceResult = state.lastAttendanceResult,
                            isProcessingTap = state.nfcProcessingTap,
                            simulateOffline = state.simulateOffline,
                            pendingOfflineCount = state.pendingOfflineTapsCount,
                            isSyncingOffline = state.isSyncingOffline,
                            voiceAlertsEnabled = state.voiceAlertsEnabled,
                            canManageReaders = canManageReaders,
                            busyKeys = state.busyKeys,
                            currentUserEmail = staff?.email,
                            currentUserName = staff?.displayName,
                            currentUserRole = effectiveRole,
                            onOpenReaderMode = onOpenNfcReaderMode,
                            onToggleSimulateOffline = { vm?.setSimulateOffline(it) },
                            onSyncOfflineQueue = { vm?.syncPendingNfcQueue() },
                            onToggleVoiceAlerts = onToggleVoiceAlerts,
                            onTestVoiceAlert = onTestVoiceAlert,
                            onSelectReader = { vm?.selectNfcReader(it) },
                            onUseThisPhoneAsReader = { name, gate ->
                                vm?.registerCurrentPhoneAsReader(context, name, gate)
                            },
                            onSaveReader = { reader, selectAfter, cb ->
                                vm?.upsertReader(reader, selectAfter, cb) ?: cb(false)
                            },
                            onToggleReaderApproval = { vm?.toggleReaderApproval(it) },
                            onDeleteReader = { vm?.deleteReader(it) },
                            onRecordManualCorrection = { stu, reason, cb ->
                                vm?.recordManualAttendanceCorrection(stu, reason, cb) ?: cb(false)
                            },
                            onRecordTap = onRecordNfcTap,
                        )
                    }
                }
                PortalModuleKey.BILLING -> {
                    item {
                        BillingModule(
                            snapshot = snapshot,
                            isSaving = "bill_save" in state.busyKeys,
                            canWrite = canWritePreviewAware("bills"),
                            onCreateBill = onCreateQuickBill,
                        )
                    }
                }
                PortalModuleKey.ACADEMICS -> {
                    item {
                        AcademicsModule(
                            snapshot = snapshot,
                            busyKeys = state.busyKeys,
                            schoolId = state.envConfig.schoolId,
                            currentUserEmail = staff?.email,
                            currentUserName = staff?.displayName,
                            currentUserRole = effectiveRole,
                            canWrite = canWritePreviewAware("academics"),
                            onPublish = onPublishAcademic,
                            onSubmitMarks = onSubmitExamMarks,
                        )
                    }
                }
                PortalModuleKey.NOTICES -> {
                    item {
                        NoticesModule(
                            snapshot = snapshot,
                            isPublishing = "notice_publish" in state.busyKeys,
                            currentUserName = staff?.displayName,
                            canWrite = canWritePreviewAware("notices"),
                            onPublish = onPublishNotice,
                        )
                    }
                }
                PortalModuleKey.OPERATIONS -> {
                    item {
                        WebsiteCmsModule(
                            snapshot = snapshot,
                            busyKeys = state.busyKeys,
                            canWriteInventory = canWritePreviewAware("inventory"),
                            onUpsertItem = onUpsertContentItem,
                            onDeleteItem = onDeleteContentItem,
                        )
                    }
                }
                PortalModuleKey.CMS -> {
                    item {
                        WebsiteCmsModule(
                            snapshot = snapshot,
                            busyKeys = state.busyKeys,
                            canWriteInventory = canWritePreviewAware("inventory"),
                            onUpsertItem = onUpsertContentItem,
                            onDeleteItem = onDeleteContentItem,
                        )
                    }
                }
                PortalModuleKey.AUDIT -> {
                    item {
                        AdminUsersModule(
                            adminConsole = state.adminConsole,
                            busyKeys = state.busyKeys,
                            isOwner = !isReadOnlyPreview && Permissions.isOwner(effectiveRole),
                            onUpdateUserRole = onUpdateUserRole,
                        )
                    }
                }
                PortalModuleKey.SETTINGS -> {
                    item {
                        CloudScopeSettingsModule(
                            state = state,
                            isSaving = "settings_save" in state.busyKeys,
                            canWrite = canWritePreviewAware("settings"),
                            settings = snapshot.settings,
                            students = snapshot.students,
                            onSaveSettings = if (isReadOnlyPreview) { _, cb -> cb(false) } else onSaveSettings,
                            onPingHealth = onPingHealth,
                        )
                    }
                }
                PortalModuleKey.DEVELOPER -> Unit
            }
        }
        }
        BackToTopButton(
            listState = activeListState,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .imePadding()
                .padding(end = 16.dp, bottom = 16.dp),
        )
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
        AnimatedVisibility(
            visible = !state.statusMessage.isNullOrBlank() || !state.errorMessage.isNullOrBlank(),
            enter = slideInVertically(initialOffsetY = { -it }) + fadeIn(),
            exit = slideOutVertically(targetOffsetY = { -it }) + fadeOut(),
            modifier = Modifier
                .align(Alignment.TopCenter)
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
        ) {
            val isErr = !state.errorMessage.isNullOrBlank()
            val bannerText = if (isErr) state.errorMessage.orEmpty() else state.statusMessage.orEmpty()
            InlineNoticeBanner(
                message = bannerText,
                isSuccess = !isErr,
                isError = isErr,
            )
        }
    }

    // Immediate feedback while verifying a tapped RFID/NFC card with the server
    if (state.nfcProcessingTap) {
        Dialog(onDismissRequest = {}) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.large,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 24.dp, vertical = 20.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    CircularProgressIndicator(color = SarthiColors.Navy, strokeWidth = 3.dp, modifier = Modifier.size(28.dp))
                    Column {
                        Text("Checking Smart Card...", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                        Text("Confirming attendance with school server", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                    }
                }
            }
        }
    }

    // Modal attendance confirmation popup shown over any Admin tab after tapping a card
    val popupResult = state.attendancePopupResult
    val popupHaptics = rememberSarthiHaptics()
    LaunchedEffect(popupResult?.timestampMs, popupResult?.outcome) {
        val result = popupResult ?: return@LaunchedEffect
        if (!state.nfcProcessingTap) {
            when (result.outcome) {
                com.successsarthi.app.attendance.AttendanceOutcome.MARKED,
                com.successsarthi.app.attendance.AttendanceOutcome.ALREADY_MARKED,
                com.successsarthi.app.attendance.AttendanceOutcome.PENDING_SYNC -> popupHaptics.success()
                else -> popupHaptics.error()
            }
        }
    }
    if (popupResult != null && !state.nfcProcessingTap) {
        Dialog(onDismissRequest = onDismissAttendancePopup) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.large,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    AttendanceResultCard(result = popupResult)
                    val isReaderUnauthorized = popupResult.outcome ==
                        com.successsarthi.app.attendance.AttendanceOutcome.READER_UNAUTHORIZED
                    val canApproveReader = canWritePreviewAware("readers")
                    if (isReaderUnauthorized && canApproveReader) {
                        Button(
                            onClick = {
                                vm?.registerCurrentPhoneAsReader(context)
                            },
                            enabled = "reader_save" !in state.busyKeys,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = SarthiColors.GoldDark,
                                contentColor = Color.White,
                            ),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) {
                            Text("Use This Phone as Reader", fontWeight = FontWeight.SemiBold)
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        if (canScanAttendance && activeModule != PortalModuleKey.ATTENDANCE) {
                            OutlinedButton(
                                onClick = {
                                    activeModule = PortalModuleKey.ATTENDANCE
                                    onDismissAttendancePopup()
                                },
                                modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                            ) {
                                Text("View Report")
                            }
                        }
                        Button(
                            onClick = onDismissAttendancePopup,
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                        ) {
                            Text("OK", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
        }
    }

    if (showSignOutDialog) {
        SarthiConfirmBottomSheet(
            title = "Sign Out?",
            message = "You will need to sign in again to access the staff workspace.",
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
