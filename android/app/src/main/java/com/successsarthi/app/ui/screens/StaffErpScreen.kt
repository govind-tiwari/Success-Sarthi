package com.successsarthi.app.ui.screens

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
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.R
import com.successsarthi.app.data.model.AdmissionRecord
import com.successsarthi.app.data.model.Permissions
import com.successsarthi.app.data.model.PortalModuleKey
import com.successsarthi.app.data.model.PublicContentItem
import com.successsarthi.app.data.model.SchoolClass
import com.successsarthi.app.data.model.SchoolSettings
import com.successsarthi.app.data.model.StaffRecord
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.data.model.SubmitMarksRequest
import com.successsarthi.app.nfc.reader.NfcReaderManager
import com.successsarthi.app.ui.components.EnvironmentBadge
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.KpiCard
import com.successsarthi.app.ui.components.formatInr
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors

@Composable
fun StaffErpScreen(
    state: SarthiUiState,
    readerManager: NfcReaderManager?,
    onRefresh: () -> Unit,
    onBackHome: () -> Unit,
    onSignOut: () -> Unit,
    onOpenNfcReaderMode: () -> Unit,
    onOpenVirtualCardMode: () -> Unit,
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
        onResult: (Boolean) -> Unit,
    ) -> Unit,
    onUpdateStudent: (StudentRecord, onResult: (Boolean) -> Unit) -> Unit,
    onSaveClass: (SchoolClass, onResult: (Boolean) -> Unit) -> Unit,
    onSaveStaff: (StaffRecord, onResult: (Boolean) -> Unit) -> Unit,
    onResetStudentPassword: (StudentRecord) -> Unit,
    onCreateQuickBill: (StudentRecord, label: String, amount: Double, mode: String, onResult: (Boolean) -> Unit) -> Unit,
    onPublishNotice: (title: String, body: String, audience: String, target: String, onResult: (Boolean) -> Unit) -> Unit,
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
    val allowedModules = remember(role, approval) {
        PortalModuleKey.entries.filter { Permissions.canAccessModule(role, approval, it) }
    }
    var activeModule by remember(allowedModules) {
        mutableStateOf(allowedModules.firstOrNull() ?: PortalModuleKey.OVERVIEW)
    }
    val snapshot = state.erpSnapshot

    Scaffold(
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
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = snapshot?.settings?.schoolName ?: "Success Sarthi ERP",
                                    style = MaterialTheme.typography.headlineSmall,
                                    color = SarthiColors.Navy,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                EnvironmentBadge(isProduction = state.envConfig.isProduction)
                            }
                            Text(
                                text = "${staff?.displayName ?: "Staff"} · ${Permissions.roleDisplayLabel(role)}",
                                style = MaterialTheme.typography.labelMedium,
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
                        IconButton(onClick = onSignOut) {
                            Icon(Icons.AutoMirrored.Outlined.Logout, contentDescription = stringResource(R.string.cd_sign_out), tint = SarthiColors.Navy)
                        }
                    }

                    // Role-gated module chips
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(allowedModules) { mod ->
                            FilterChip(
                                selected = activeModule == mod,
                                onClick = { activeModule = mod },
                                label = { Text(mod.label) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = SarthiColors.Navy,
                                    selectedLabelColor = Color.White,
                                ),
                            )
                        }
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        },
    ) { padding ->
        if (state.isRefreshing && snapshot == null) {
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

            if (snapshot == null) {
                item {
                    InlineNoticeBanner(
                        message = if (state.envConfig.isProduction) {
                            "Production AWS Amplify backend is pending AppSync resolver wiring. Use UAT build to operate live ERP records."
                        } else {
                            "Unable to load ERP snapshot. Tap refresh to retry."
                        },
                        isError = !state.envConfig.isProduction,
                    )
                }
                return@LazyColumn
            }

            when (activeModule) {
                PortalModuleKey.OVERVIEW -> {
                    val paidTotal = snapshot.bills.filter { it.status == "paid" }.sumOf { it.total }
                    val pendingAdm = snapshot.admissions.count { it.status == "pending" }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            KpiCard("Students", "${snapshot.students.size}", SarthiColors.Navy, "${snapshot.classes.size} classes", Modifier.weight(1f))
                            KpiCard("Pending Admissions", "$pendingAdm", SarthiColors.GoldDark, "${snapshot.admissions.size} total", Modifier.weight(1f))
                        }
                    }
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            KpiCard("Fee Collected", formatInr(paidTotal), SarthiColors.SuccessText, "${snapshot.bills.size} bills", Modifier.weight(1f))
                            KpiCard("NFC Logs", "${snapshot.attendance.size}", SarthiColors.Navy, "${snapshot.readers.size} readers", Modifier.weight(1f))
                        }
                    }
                    item {
                        Surface(
                            color = SarthiColors.SurfaceWhite,
                            shape = MaterialTheme.shapes.medium,
                            border = BorderStroke(1.dp, SarthiColors.Border),
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Connected Backend", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                                Text(state.providerLabel, style = MaterialTheme.typography.bodyMedium, color = SarthiColors.Ink)
                                Text(
                                    state.envConfig.apiBaseUrl.ifBlank { "No API URL configured" },
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                if (Permissions.canAccessModule(role, approval, PortalModuleKey.ATTENDANCE)) {
                                    androidx.compose.material3.Button(
                                        onClick = onOpenNfcReaderMode,
                                        colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                                            containerColor = SarthiColors.Navy,
                                            contentColor = Color.White,
                                        ),
                                        modifier = Modifier.fillMaxWidth().height(48.dp),
                                    ) {
                                        Text("Open NFC Reader Mode (Mode A)")
                                    }
                                }
                                if (!state.envConfig.isProduction) {
                                    androidx.compose.material3.OutlinedButton(
                                        onClick = onOpenVirtualCardMode,
                                        modifier = Modifier.fillMaxWidth().height(48.dp),
                                    ) {
                                        Text("Virtual Student Card — HCE Test (Mode B)")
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
                            canWriteStudents = Permissions.canWriteCollection(role, approval, "students"),
                            canWriteClasses = Permissions.canWriteCollection(role, approval, "classes"),
                            canWriteStaff = Permissions.canWriteCollection(role, approval, "staff"),
                            canResetPasswords = Permissions.canWriteCollection(role, approval, "students"),
                            lastScannedNfcCode = state.lastScannedNfcCode,
                            readerManager = readerManager,
                            onUpdateAdmissionStatus = onUpdateAdmissionStatus,
                            onAddStudent = onAddStudent,
                            onUpdateStudent = onUpdateStudent,
                            onSaveClass = onSaveClass,
                            onSaveStaff = onSaveStaff,
                            onResetStudentPassword = onResetStudentPassword,
                        )
                    }
                }
                PortalModuleKey.ATTENDANCE -> {
                    item {
                        NfcAttendanceModule(
                            snapshot = snapshot,
                            lastScannedCode = state.lastScannedNfcCode,
                            isProcessingTap = state.nfcProcessingTap,
                            isProduction = state.envConfig.isProduction,
                            onOpenReaderMode = onOpenNfcReaderMode,
                            onOpenVirtualCard = onOpenVirtualCardMode,
                            onRecordTap = onRecordNfcTap,
                        )
                    }
                }
                PortalModuleKey.BILLING -> {
                    item {
                        BillingModule(
                            snapshot = snapshot,
                            isSaving = "bill_save" in state.busyKeys,
                            canWrite = Permissions.canWriteCollection(role, approval, "bills"),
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
                            currentUserRole = role,
                            canWrite = Permissions.canWriteCollection(role, approval, "academics"),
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
                            canWrite = Permissions.canWriteCollection(role, approval, "notices"),
                            onPublish = onPublishNotice,
                        )
                    }
                }
                PortalModuleKey.OPERATIONS -> {
                    item { InventoryModule(snapshot = snapshot) }
                }
                PortalModuleKey.CMS -> {
                    item {
                        WebsiteCmsModule(
                            snapshot = snapshot,
                            busyKeys = state.busyKeys,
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
                            isOwner = Permissions.isOwner(role),
                            onUpdateUserRole = onUpdateUserRole,
                        )
                    }
                }
                PortalModuleKey.SETTINGS -> {
                    item {
                        CloudScopeSettingsModule(
                            state = state,
                            isSaving = "settings_save" in state.busyKeys,
                            settings = snapshot.settings,
                            students = snapshot.students,
                            onSaveSettings = onSaveSettings,
                            onPingHealth = onPingHealth,
                        )
                    }
                }
            }
        }
    }
}
