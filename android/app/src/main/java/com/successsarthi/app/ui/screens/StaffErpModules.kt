package com.successsarthi.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Assignment
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Campaign
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.CloudSync
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.LockOpen
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Remove
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material.icons.outlined.Undo
import androidx.compose.material.icons.outlined.VolumeOff
import androidx.compose.material.icons.outlined.VolumeUp
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.SarthiApplication
import com.successsarthi.app.attendance.AttendanceProcessResult
import com.successsarthi.app.data.model.AcademicAttachment
import com.successsarthi.app.data.model.AcademicItem
import com.successsarthi.app.data.model.AdminConsoleData
import com.successsarthi.app.data.model.AssignableRole
import com.successsarthi.app.data.model.CardReaderDevice
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.FeeBill
import com.successsarthi.app.data.model.InventoryItem
import com.successsarthi.app.data.model.NoticeRecord
import com.successsarthi.app.data.model.SchoolSettings
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.data.model.SubmitMarksEntry
import com.successsarthi.app.data.model.SubmitMarksRequest
import com.successsarthi.app.data.model.areSectionsEnabled
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.data.model.isAcademicPastDue
import com.successsarthi.app.data.model.splitClassTag
import com.successsarthi.app.data.model.todayIsoDateLocal
import com.successsarthi.app.data.model.tomorrowIsoDate
import com.successsarthi.app.ui.components.AttendanceResultCard
import com.successsarthi.app.ui.components.DEFAULT_EXAMS
import com.successsarthi.app.ui.components.DEFAULT_SECTIONS
import com.successsarthi.app.ui.components.DEFAULT_SUBJECTS
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.EnvironmentBadge
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.MorphButtonPhase
import com.successsarthi.app.ui.components.MorphingActionButton
import com.successsarthi.app.ui.components.SarthiConfirmBottomSheet
import com.successsarthi.app.ui.components.SarthiDropdown
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.UnifiedFileUploaderBar
import com.successsarthi.app.ui.components.calculateCbseGrade
import com.successsarthi.app.ui.components.formatInr
import com.successsarthi.app.ui.components.rememberSarthiViewModel
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun NfcAttendanceModule(
    snapshot: ErpSnapshot,
    readers: List<CardReaderDevice> = snapshot.readers,
    selectedReaderId: String = "",
    lastScannedCode: String?,
    lastAttendanceResult: AttendanceProcessResult? = null,
    isProcessingTap: Boolean = false,
    simulateOffline: Boolean = false,
    pendingOfflineCount: Int = 0,
    isSyncingOffline: Boolean = false,
    voiceAlertsEnabled: Boolean = true,
    canManageReaders: Boolean = false,
    busyKeys: Set<String> = emptySet(),
    currentUserEmail: String? = null,
    currentUserName: String? = null,
    currentUserRole: String? = null,
    onOpenReaderMode: () -> Unit = {},
    onToggleSimulateOffline: (Boolean) -> Unit = {},
    onSyncOfflineQueue: () -> Unit = {},
    onToggleVoiceAlerts: () -> Unit = {},
    onTestVoiceAlert: () -> Unit = {},
    onSelectReader: (String) -> Unit = {},
    onUseThisPhoneAsReader: (customName: String?, gate: String) -> Unit = { _, _ -> },
    onSaveReader: (CardReaderDevice, selectAfterSave: Boolean, onResult: (Boolean) -> Unit) -> Unit = { _, _, cb -> cb(false) },
    onToggleReaderApproval: (CardReaderDevice) -> Unit = {},
    onDeleteReader: (String) -> Unit = {},
    onRecordManualCorrection: (StudentRecord, String, (Boolean) -> Unit) -> Unit = { _, _, cb -> cb(false) },
    onRecordTap: (cardCode: String, eventType: String) -> Unit,
) {
    var subTab by remember { mutableIntStateOf(0) }
    var manualCode by remember(lastScannedCode) { mutableStateOf(lastScannedCode.orEmpty()) }
    val allReaders = remember(readers, snapshot.readers) {
        if (readers.isNotEmpty()) readers else snapshot.readers
    }
    val activeReader = remember(allReaders, selectedReaderId) {
        allReaders.find { it.id == selectedReaderId }
            ?: allReaders.firstOrNull { it.approved }
            ?: allReaders.firstOrNull()
    }
    val hasApprovedReader = remember(allReaders) { allReaders.any { it.approved } }
    val readerOptions = remember(allReaders) {
        allReaders.map { r ->
            r.id to "${r.name} (${r.gate.ifBlank { "Main Gate" }}) — ${if (r.approved) "Approved" else "Blocked"}"
        }
    }
    val sectionsEnabled = snapshot.settings.areSectionsEnabled()

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // Header matching Web "Attendance & Reports"
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = "Attendance & Reports",
                style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold),
                color = SarthiColors.Navy,
            )
            Text(
                text = "Daily class register, Excel/PDF exports & 13.56 MHz RFID/NFC scanner · Cut-off ${snapshot.settings.cutoffTime} IST",
                style = MaterialTheme.typography.bodySmall,
                color = SarthiColors.InkSubtle,
            )
        }

        // Mode Tabs (matching Web "Daily Report" | "NFC Scanner & Logs")
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                FilterChip(
                    selected = subTab == 0,
                    onClick = { subTab = 0 },
                    label = {
                        Text(
                            text = "Daily Report",
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.fillMaxWidth(),
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        )
                    },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = SarthiColors.Navy,
                        selectedLabelColor = Color.White,
                    ),
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                )
                FilterChip(
                    selected = subTab == 1,
                    onClick = { subTab = 1 },
                    label = {
                        Text(
                            text = "NFC Scanner",
                            maxLines = 1,
                            softWrap = false,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.fillMaxWidth(),
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        )
                    },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = SarthiColors.Navy,
                        selectedLabelColor = Color.White,
                    ),
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                )
            }
        }

        // Action row on Scanner tab (matching Web "Simulate Offline" & "Phone Scanner Mode")
        if (subTab == 1) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedButton(
                    onClick = { onToggleSimulateOffline(!simulateOffline) },
                    border = BorderStroke(
                        1.dp,
                        if (simulateOffline) SarthiColors.WarningText.copy(alpha = 0.6f) else SarthiColors.Border,
                    ),
                    colors = ButtonDefaults.outlinedButtonColors(
                        containerColor = if (simulateOffline) SarthiColors.WarningBg else SarthiColors.SurfaceWhite,
                        contentColor = if (simulateOffline) SarthiColors.WarningText else SarthiColors.Ink,
                    ),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("simulate_offline_button"),
                ) {
                    Icon(Icons.Outlined.WifiOff, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = if (simulateOffline) "Queue On" else "Offline Mode",
                        maxLines = 1,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Button(
                    onClick = onOpenReaderMode,
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                    modifier = Modifier.weight(1f).heightIn(min = 48.dp).testTag("phone_scanner_mode_button"),
                ) {
                    Icon(Icons.Outlined.PhoneAndroid, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Phone Scanner",
                        maxLines = 1,
                        softWrap = false,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        // Reader Status & Voice Controls Bar (active across Daily Report & NFC Scanner tabs)
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    StatusPill(
                        text = when {
                            activeReader?.approved == true -> "Reader Ready"
                            hasApprovedReader -> "Select Reader"
                            else -> "Setup Reader"
                        },
                        containerColor = if (activeReader?.approved == true) SarthiColors.SuccessBg else SarthiColors.WarningBg,
                        contentColor = if (activeReader?.approved == true) SarthiColors.SuccessText else SarthiColors.WarningText,
                    )
                    Text(
                        text = activeReader?.name ?: "Tap cards on phone NFC or add a reader",
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.InkSubtle,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedButton(
                        onClick = onToggleVoiceAlerts,
                        border = BorderStroke(
                            1.dp,
                            if (voiceAlertsEnabled) SarthiColors.SuccessText.copy(alpha = 0.5f) else SarthiColors.Border,
                        ),
                        colors = ButtonDefaults.outlinedButtonColors(
                            containerColor = if (voiceAlertsEnabled) SarthiColors.SuccessBg else SarthiColors.SurfaceWhite,
                            contentColor = if (voiceAlertsEnabled) SarthiColors.SuccessText else SarthiColors.InkSubtle,
                        ),
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) {
                        Icon(
                            imageVector = if (voiceAlertsEnabled) Icons.Outlined.VolumeUp else Icons.Outlined.VolumeOff,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(if (voiceAlertsEnabled) "Voice On" else "Voice Muted", maxLines = 1)
                    }
                    OutlinedButton(
                        onClick = onTestVoiceAlert,
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) {
                        Icon(Icons.Outlined.VolumeUp, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Test Voice", maxLines = 1)
                    }
                }
            }
        }

        if (subTab == 0) {
            AttendanceReportSection(
                snapshot = snapshot,
                currentUserEmail = currentUserEmail,
                currentUserName = currentUserName,
                currentUserRole = currentUserRole,
            )
        } else {
            // Active Reader / Phone + Tap / Enter Card UID + Quick Tap + Manual Correction (matches Web)
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        text = "Active Reader / Phone",
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                        color = SarthiColors.Navy,
                    )
                    if (allReaders.isNotEmpty()) {
                        SarthiDropdown(
                            label = "Select Reader or Phone",
                            selectedValue = activeReader?.id.orEmpty(),
                            options = readerOptions,
                            onSelect = onSelectReader,
                        )
                    } else {
                        Surface(
                            color = SarthiColors.WarningBg,
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, SarthiColors.WarningText.copy(alpha = 0.3f)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = "No reader/phone registered yet. Add this phone as an approved reader to mark attendance.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = SarthiColors.WarningText,
                                )
                                if (canManageReaders) {
                                    Button(
                                        onClick = { onUseThisPhoneAsReader(null, "Main Gate") },
                                        enabled = "reader_save" !in busyKeys,
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = SarthiColors.Navy,
                                            contentColor = Color.White,
                                        ),
                                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("inline_use_phone_reader_button"),
                                    ) {
                                        Icon(Icons.Outlined.PhoneAndroid, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Text("Use This Phone as Reader", fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                    }

                    Text(
                        text = "Tap / Enter Card UID or Code",
                        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                        color = SarthiColors.Navy,
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        OutlinedTextField(
                            value = manualCode,
                            onValueChange = { manualCode = it },
                            placeholder = {
                                Text(
                                    text = "04A28811 / NTAG-04A2",
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                    maxLines = 1,
                                    softWrap = false,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            },
                            singleLine = true,
                            textStyle = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                            modifier = Modifier.weight(1f),
                        )
                        Button(
                            onClick = { onRecordTap(manualCode, "tap_in") },
                            enabled = !isProcessingTap && manualCode.trim().isNotBlank(),
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                            modifier = Modifier.heightIn(min = 52.dp).testTag("attendance_tap_button"),
                        ) {
                            if (isProcessingTap) {
                                CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                            } else {
                                Icon(Icons.Outlined.Nfc, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Tap")
                            }
                        }
                    }

                    QuickTapLinkedCardsSection(
                        students = snapshot.students,
                        staff = snapshot.staff,
                        isProcessingTap = isProcessingTap,
                        onQuickTap = { token -> onRecordTap(token, "quick_tap") },
                    )

                    lastAttendanceResult?.let { latest ->
                        AttendanceResultCard(result = latest)
                    }

                    OfflineQueueBanner(
                        pendingCount = pendingOfflineCount,
                        isSyncing = isSyncingOffline,
                        onSyncNow = onSyncOfflineQueue,
                    )

                    ManualAttendanceCorrectionCard(
                        students = snapshot.students,
                        sectionsEnabled = sectionsEnabled,
                        isSaving = "manual_attendance" in busyKeys,
                        onSubmitCorrection = onRecordManualCorrection,
                    )
                }
            }

            // Approved Readers & Phones CRUD (matches Web right column)
            ApprovedReadersCard(
                readers = allReaders,
                selectedReaderId = activeReader?.id.orEmpty(),
                canManageReaders = canManageReaders,
                isSaving = "reader_save" in busyKeys,
                busyKeys = busyKeys,
                onSelectReader = onSelectReader,
                onUseThisPhone = onUseThisPhoneAsReader,
                onSaveReader = onSaveReader,
                onToggleApproval = onToggleReaderApproval,
                onDeleteReader = onDeleteReader,
            )

            // Live Attendance Log
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Live Attendance Log (${snapshot.attendance.size})",
                        style = MaterialTheme.typography.titleSmall,
                        color = SarthiColors.Navy,
                    )
                    if (snapshot.attendance.isEmpty()) {
                        EmptyStateCard(
                            icon = Icons.Outlined.Nfc,
                            title = "No Card Scans Yet",
                            message = "Student smart card scans will appear here as they check in.",
                        )
                    } else {
                        if (snapshot.attendance.size > 40) {
                            Text(
                                text = "Showing 40 of ${snapshot.attendance.size} recent logs",
                                style = MaterialTheme.typography.labelSmall,
                                color = SarthiColors.InkMuted,
                            )
                        }
                        snapshot.attendance.take(40).forEach { evt ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                    Text(evt.personName, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                                    Text(
                                        "${evt.dateKey} · ${com.successsarthi.app.ui.components.formatIstClockShort(evt.timestampMs)} · ${evt.cardCode}",
                                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                        color = SarthiColors.InkSubtle,
                                    )
                                }
                                val badgeText = evt.attendanceStatus?.takeIf { it.isNotBlank() } ?: evt.eventType.replace('_', ' ').uppercase()
                                StatusPill(
                                    badgeText,
                                    when {
                                        evt.eventType.startsWith("rejected") -> SarthiColors.DangerBg
                                        evt.eventType == "tap_out" || evt.attendanceStatus == "TAP_OUT" -> SarthiColors.InfoBg
                                        evt.attendanceStatus == "LATE" -> SarthiColors.WarningBg
                                        else -> SarthiColors.SuccessBg
                                    },
                                    when {
                                        evt.eventType.startsWith("rejected") -> SarthiColors.DangerText
                                        evt.eventType == "tap_out" || evt.attendanceStatus == "TAP_OUT" -> SarthiColors.InfoText
                                        evt.attendanceStatus == "LATE" -> SarthiColors.WarningText
                                        else -> SarthiColors.SuccessText
                                    },
                                )
                            }
                            HorizontalDivider(color = SarthiColors.Border)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun BillingModule(
    snapshot: ErpSnapshot,
    isSaving: Boolean = false,
    canWrite: Boolean,
    onCreateBill: (StudentRecord, label: String, amount: Double, mode: String, onResult: (Boolean) -> Unit) -> Unit,
) {
    val focusManager = LocalFocusManager.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = remember(context) { (context.applicationContext as? SarthiApplication)?.container?.repository }
    val vm = rememberSarthiViewModel()
    val vmState = vm?.uiState?.collectAsState()?.value
    val billBusyKeys = vmState?.busyKeys ?: emptySet()
    var billingSubTab by remember { mutableIntStateOf(0) }
    var selectedStudentId by remember(snapshot.students) { mutableStateOf(snapshot.students.firstOrNull()?.id.orEmpty()) }
    var billLabel by remember { mutableStateOf("Monthly Tuition Fee") }
    var amountText by remember { mutableStateOf("") }
    var mode by remember { mutableStateOf("upi") }
    var receiptSuccess by remember { mutableStateOf(false) }
    var billActionBusyId by remember { mutableStateOf<String?>(null) }
    var billActionFeedback by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    var pendingMarkPaidBill by remember { mutableStateOf<FeeBill?>(null) }
    var pendingReturnBill by remember { mutableStateOf<FeeBill?>(null) }
    var returnReason by remember { mutableStateOf("") }
    var pendingDeleteBill by remember { mutableStateOf<FeeBill?>(null) }

    fun updateBillStatus(bill: FeeBill, newStatus: String, reason: String? = null) {
        val token = vmState?.staffSession?.idToken
        if (repo == null || token.isNullOrBlank()) {
            billActionFeedback = "Sign in required to update bill ${bill.billNumber}." to true
            return
        }
        val updated = bill.copy(
            status = newStatus,
            reason = reason?.trim()?.takeIf { it.isNotBlank() } ?: bill.reason,
        )
        scope.launch {
            billActionBusyId = bill.id
            billActionFeedback = null
            try {
                repo.upsertRecords(token, "bills", listOf(updated), FeeBill.serializer())
                billActionFeedback = (if (newStatus == "paid") "Marked ${bill.billNumber} as paid." else "Returned ${bill.billNumber}.") to false
                vm?.refreshStaffWorkspace(token)
            } catch (e: Exception) {
                billActionFeedback = (e.message ?: "Failed to update ${bill.billNumber}.") to true
            } finally {
                billActionBusyId = null
            }
        }
    }

    LaunchedEffect(receiptSuccess) {
        if (receiptSuccess) {
            delay(1800L)
            receiptSuccess = false
        }
    }

    val sectionsEnabled = snapshot.settings.areSectionsEnabled()
    val studentOptions = remember(snapshot.students, sectionsEnabled) {
        snapshot.students.map { it.id to "${it.name} · ${formatClassLabel(it.className, it.section, sectionsEnabled)} (${it.loginId})" }
    }
    val selectedStudent = remember(snapshot.students, selectedStudentId) {
        snapshot.students.firstOrNull { it.id == selectedStudentId } ?: snapshot.students.firstOrNull()
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val tabs = listOf(
                0 to "Counter",
                1 to "Verifications",
                2 to "Student Ledger",
                3 to "Offers",
                4 to "QR & Monthly Run",
            )
            items(tabs, key = { it.first }) { (idx, label) ->
                FilterChip(
                    selected = billingSubTab == idx,
                    onClick = { billingSubTab = idx },
                    label = { Text(label) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = SarthiColors.Navy,
                        selectedLabelColor = Color.White,
                    ),
                )
            }
        }

        if (billingSubTab == 1 && vmState != null) {
            AdminVerificationQueueTab(state = vmState, canWrite = canWrite, vm = vm)
            return@Column
        }
        if (billingSubTab == 2 && vmState != null) {
            AdminStudentFeeOverviewTab(snapshot = snapshot, state = vmState, vm = vm)
            return@Column
        }
        if (billingSubTab == 3 && vmState != null) {
            AdminOffersManagerTab(state = vmState, canWrite = canWrite, vm = vm)
            return@Column
        }
        if (billingSubTab == 4 && vmState != null) {
            AdminQrAndMonthlyRunTab(state = vmState, canWrite = canWrite, vm = vm)
            return@Column
        }

        if (canWrite && selectedStudent != null) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Quick Fee Receipt", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    SarthiDropdown(
                        label = "Select Student",
                        selectedValue = selectedStudent.id,
                        options = studentOptions,
                        onSelect = { selectedStudentId = it },
                    )
                    OutlinedTextField(
                        value = billLabel,
                        onValueChange = { billLabel = it },
                        label = { Text("Item / Fee Label") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Words,
                            imeAction = ImeAction.Next,
                        ),
                        keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = amountText,
                        onValueChange = { amountText = it },
                        label = { Text("Amount (₹)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Number,
                            imeAction = ImeAction.Done,
                        ),
                        keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(listOf("upi", "cash", "razorpay", "cheque")) { m ->
                            FilterChip(selected = mode == m, onClick = { mode = m }, label = { Text(m.uppercase()) })
                        }
                    }
                    val receiptPhase = when {
                        isSaving -> MorphButtonPhase.LOADING
                        receiptSuccess -> MorphButtonPhase.SUCCESS
                        else -> MorphButtonPhase.IDLE
                    }
                    MorphingActionButton(
                        idleLabel = "Record Paid Receipt",
                        loadingLabel = "Saving Receipt...",
                        successLabel = "Receipt Recorded",
                        phase = receiptPhase,
                        enabled = (amountText.toDoubleOrNull() ?: 0.0) > 0.0 && billLabel.isNotBlank(),
                        onClick = {
                            onCreateBill(selectedStudent, billLabel, amountText.toDoubleOrNull() ?: 0.0, mode) { ok ->
                                if (ok) {
                                    amountText = ""
                                    receiptSuccess = true
                                }
                            }
                        },
                    )
                }
            }
        }

        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Bills & Receipts (${snapshot.bills.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                billActionFeedback?.let { (msg, isErr) ->
                    InlineNoticeBanner(message = msg, isSuccess = !isErr, isError = isErr)
                }
                if (snapshot.bills.isEmpty()) {
                    EmptyStateCard(
                        icon = Icons.Outlined.ReceiptLong,
                        title = "No Fee Receipts Yet",
                        message = "Recorded tuition and fee receipts will appear here.",
                    )
                } else {
                    if (snapshot.bills.size > 25) {
                        Text(
                            text = "Showing 25 of ${snapshot.bills.size} bills",
                            style = MaterialTheme.typography.labelSmall,
                            color = SarthiColors.InkMuted,
                        )
                    }
                    snapshot.bills.take(25).forEach { b ->
                        val isBusy = billActionBusyId == b.id || "bills_del_${b.id}" in billBusyKeys
                        val statusBg = when (b.status) {
                            "paid" -> SarthiColors.SuccessBg
                            "pending" -> SarthiColors.WarningBg
                            else -> SarthiColors.DangerBg
                        }
                        val statusFg = when (b.status) {
                            "paid" -> SarthiColors.SuccessText
                            "pending" -> SarthiColors.WarningText
                            else -> SarthiColors.DangerText
                        }
                        val statusLabel = when {
                            b.status == "paid" -> "PAID"
                            b.status == "pending" -> "PENDING"
                            !b.reason.isNullOrBlank() -> "RETURNED"
                            else -> b.status.uppercase()
                        }
                        Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${b.billNumber} · ${b.studentName}", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                                    Text(
                                        buildString {
                                            append("${b.dateKey} · ${b.paymentMode.uppercase()}")
                                            if ((b.status == "returned" || b.status == "cancelled") && !b.reason.isNullOrBlank()) {
                                                append(" · ${b.reason}")
                                            }
                                        },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkSubtle,
                                    )
                                }
                                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(
                                        formatInr(b.total),
                                        style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                        color = SarthiColors.Navy,
                                    )
                                    StatusPill(statusLabel, statusBg, statusFg)
                                }
                            }
                            if (canWrite) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.End,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    if (b.status == "pending") {
                                        TextButton(
                                            onClick = { pendingMarkPaidBill = b },
                                            enabled = !isBusy,
                                        ) {
                                            Icon(Icons.Outlined.CheckCircle, contentDescription = null, tint = SarthiColors.SuccessText, modifier = Modifier.size(16.dp))
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text("Mark Paid", color = SarthiColors.SuccessText)
                                        }
                                    }
                                    if (b.status == "paid") {
                                        TextButton(
                                            onClick = {
                                                returnReason = ""
                                                pendingReturnBill = b
                                            },
                                            enabled = !isBusy,
                                        ) {
                                            Icon(Icons.Outlined.Undo, contentDescription = null, tint = SarthiColors.DangerText, modifier = Modifier.size(16.dp))
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text("Return", color = SarthiColors.DangerText)
                                        }
                                    }
                                    if (b.status == "returned" || b.status == "cancelled" || b.status == "pending") {
                                        IconButton(
                                            onClick = { pendingDeleteBill = b },
                                            enabled = !isBusy,
                                        ) {
                                            Icon(Icons.Outlined.Delete, contentDescription = "Delete bill", tint = SarthiColors.DangerText, modifier = Modifier.size(18.dp))
                                        }
                                    }
                                }
                            }
                        }
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            }
        }
    }

    pendingMarkPaidBill?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingMarkPaidBill = null },
            title = { Text("Mark Bill Paid?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Mark ${target.billNumber} (${target.studentName} · ${formatInr(target.total)}) as paid?",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingMarkPaidBill = null
                        updateBillStatus(target, "paid")
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                ) {
                    Text("Mark Paid")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingMarkPaidBill = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }

    pendingReturnBill?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingReturnBill = null },
            title = { Text("Return Bill?", color = SarthiColors.Navy) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Mark ${target.billNumber} (${target.studentName} · ${formatInr(target.total)}) as returned?",
                        style = MaterialTheme.typography.bodyMedium,
                        color = SarthiColors.InkMuted,
                    )
                    OutlinedTextField(
                        value = returnReason,
                        onValueChange = { returnReason = it },
                        label = { Text("Return reason (optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val reason = returnReason.trim()
                        pendingReturnBill = null
                        updateBillStatus(target, "returned", reason)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.DangerText, contentColor = Color.White),
                ) {
                    Text("Confirm Return")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingReturnBill = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }

    pendingDeleteBill?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDeleteBill = null },
            title = { Text("Delete Bill?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Permanently delete ${target.billNumber} (${target.studentName} · ${formatInr(target.total)})? This cannot be undone.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingDeleteBill = null
                        vm?.deleteCollectionRecord("bills", target.id, target.billNumber)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.DangerText, contentColor = Color.White),
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteBill = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }
}

@Composable
fun AcademicsModule(
    snapshot: ErpSnapshot,
    busyKeys: Set<String> = emptySet(),
    schoolId: String,
    currentUserEmail: String?,
    currentUserName: String?,
    currentUserRole: String?,
    canWrite: Boolean,
    onPublish: (kind: String, className: String, section: String, subject: String, title: String, slot: String, onResult: (Boolean) -> Unit) -> Unit,
    onSubmitMarks: (SubmitMarksRequest, onResult: (Boolean) -> Unit) -> Unit,
) {
    val vm = rememberSarthiViewModel()
    val focusManager = LocalFocusManager.current
    val isSubmittingMarks = "marks_submit" in busyKeys
    val isPublishingAcademic = "academic_publish" in busyKeys
    var subTab by remember { mutableIntStateOf(if (canWrite) 0 else 1) }
    var pendingDeleteAcademic by remember { mutableStateOf<AcademicItem?>(null) }

    val linkedTeacher = remember(snapshot.staff, currentUserEmail, currentUserName) {
        snapshot.staff.firstOrNull { stf ->
            (!currentUserEmail.isNullOrBlank() && stf.email.equals(currentUserEmail, ignoreCase = true)) ||
                (!currentUserName.isNullOrBlank() && stf.name.equals(currentUserName, ignoreCase = true))
        }
    }
    val isPrivileged = AssignableRole.normalize(currentUserRole) in setOf(AssignableRole.OWNER, AssignableRole.EXECUTIVE)

    val sectionsEnabled = snapshot.settings.areSectionsEnabled()
    val allClassPairs = remember(snapshot.classes, snapshot.students, sectionsEnabled) {
        val fromClasses = snapshot.classes.map { formatClassLabel(it.name, it.section, sectionsEnabled) }
        val fromStudents = snapshot.students.map { formatClassLabel(it.className, it.section, sectionsEnabled) }
        (fromClasses + fromStudents).filter { it.isNotBlank() && it != "-" }.distinct().sorted()
            .ifEmpty { if (sectionsEnabled) listOf("Grade 5-A") else listOf("Grade 5") }
    }
    val allowedClassPairs = remember(allClassPairs, linkedTeacher, isPrivileged, sectionsEnabled) {
        if (!isPrivileged && linkedTeacher != null && linkedTeacher.assignedClasses.isNotEmpty()) {
            val normalizedAssigned = linkedTeacher.assignedClasses.map {
                val (c, s) = splitClassTag(it, sectionsEnabled)
                formatClassLabel(c, s, sectionsEnabled)
            }.toSet()
            allClassPairs.filter { normalizedAssigned.contains(it) }.ifEmpty { allClassPairs }
        } else {
            allClassPairs
        }
    }
    val allowedSubjects = remember(linkedTeacher, isPrivileged) {
        if (!isPrivileged && linkedTeacher != null && linkedTeacher.assignedSubjects.isNotEmpty()) {
            linkedTeacher.assignedSubjects
        } else {
            DEFAULT_SUBJECTS
        }
    }

    // Publish / Edit item state
    var editingAcademic by remember { mutableStateOf<AcademicItem?>(null) }
    var kind by remember { mutableStateOf("homework") }
    var pubClassKey by remember(allowedClassPairs) { mutableStateOf(allowedClassPairs.first()) }
    var pubSubject by remember(allowedSubjects) { mutableStateOf(allowedSubjects.firstOrNull() ?: "Mathematics") }
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var slot by remember { mutableStateOf("") }
    var dueDate by remember { mutableStateOf(tomorrowIsoDate()) }
    var published by remember { mutableStateOf(true) }
    var attachments by remember { mutableStateOf<List<AcademicAttachment>>(emptyList()) }
    var pendingDeletedAttachmentKeys by remember { mutableStateOf<List<String>>(emptyList()) }
    var tableColumns by remember { mutableStateOf<List<String>>(emptyList()) }
    var tableRows by remember { mutableStateOf<List<List<String>>>(emptyList()) }
    val todayDateKey = remember { todayIsoDateLocal() }

    // Exam marks entry state
    var examName by remember { mutableStateOf(DEFAULT_EXAMS.first()) }
    var marksClassKey by remember(allowedClassPairs) { mutableStateOf(allowedClassPairs.first()) }
    var marksSubject by remember(allowedSubjects) { mutableStateOf(allowedSubjects.firstOrNull() ?: "Mathematics") }
    var maxScoreText by remember { mutableStateOf("100") }
    var notifyStudent by remember { mutableStateOf(true) }
    var notifyClassTeacher by remember { mutableStateOf(true) }
    val scoreDrafts = remember { mutableStateMapOf<String, String>() }

    val selectedClassObj = remember(snapshot.classes, marksClassKey, sectionsEnabled) {
        snapshot.classes.firstOrNull { formatClassLabel(it.name, it.section, sectionsEnabled) == marksClassKey }
    }
    val (marksClassName, marksSection) = remember(marksClassKey, sectionsEnabled) {
        splitClassTag(marksClassKey, sectionsEnabled)
    }
    val classStudents = remember(snapshot.students, marksClassName, marksSection, sectionsEnabled) {
        snapshot.students.filter {
            it.className.equals(marksClassName, ignoreCase = true) &&
                (!sectionsEnabled || it.section.equals(marksSection, ignoreCase = true))
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (canWrite) {
                item {
                    FilterChip(
                        selected = subTab == 0,
                        onClick = { subTab = 0 },
                        label = { Text("Submit Exam Marks") },
                        colors = FilterChipDefaults.filterChipColors(selectedContainerColor = SarthiColors.Navy, selectedLabelColor = Color.White),
                    )
                }
            }
            item {
                FilterChip(
                    selected = subTab == 1,
                    onClick = { subTab = 1 },
                    label = { Text("Homework & Timetables") },
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = SarthiColors.Navy, selectedLabelColor = Color.White),
                )
            }
            item {
                FilterChip(
                    selected = subTab == 2,
                    onClick = { subTab = 2 },
                    label = { Text("Holidays & Events (${snapshot.holidays.size})") },
                    leadingIcon = { Icon(Icons.Outlined.CalendarMonth, contentDescription = null, modifier = Modifier.size(16.dp)) },
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = SarthiColors.Navy, selectedLabelColor = Color.White, selectedLeadingIconColor = Color.White),
                )
            }
        }

        if (subTab == 2) {
            StaffHolidaysModule(snapshot = snapshot, canWrite = canWrite)
        } else if (canWrite && subTab == 0) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Submit Subject Marks & Notify", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    if (linkedTeacher != null && !isPrivileged) {
                        Text(
                            text = "Teacher scope: ${linkedTeacher.name} · ${allowedSubjects.joinToString(", ")}",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.GoldDark,
                        )
                    }
                    SarthiDropdown(
                        label = "Exam",
                        selectedValue = examName,
                        options = DEFAULT_EXAMS.map { it to it },
                        onSelect = { examName = it },
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SarthiDropdown(
                            label = if (sectionsEnabled) "Class & Section" else "Class",
                            selectedValue = marksClassKey,
                            options = allowedClassPairs.map { pair -> pair to pair },
                            onSelect = { marksClassKey = it },
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedTextField(
                            value = maxScoreText,
                            onValueChange = { maxScoreText = it },
                            label = { Text("Max Marks", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.width(104.dp),
                        )
                    }
                    SarthiDropdown(
                        label = "Subject",
                        selectedValue = marksSubject,
                        options = allowedSubjects.map { it to it },
                        onSelect = { marksSubject = it },
                    )
                    if (!selectedClassObj?.teacherName.isNullOrBlank()) {
                        InlineNoticeBanner(
                            message = "Class Teacher: ${selectedClassObj!!.teacherName} (receives CC summary when checked).",
                        )
                    }

                    HorizontalDivider(color = SarthiColors.Border)
                    if (classStudents.isEmpty()) {
                        Text("No students enrolled in $marksClassKey yet.", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                    } else {
                        val maxScore = maxScoreText.toDoubleOrNull()?.takeIf { it > 0.0 } ?: 100.0
                        classStudents.forEach { stu ->
                            val existingScore = stu.marks.firstOrNull {
                                it.subject.equals(marksSubject, ignoreCase = true) &&
                                    (it.examName.isNullOrBlank() || it.examName.equals(examName, ignoreCase = true))
                            }?.score
                            val raw = scoreDrafts[stu.id] ?: existingScore?.toInt()?.toString().orEmpty()
                            val parsed = raw.toDoubleOrNull()
                            val grade = if (parsed != null) calculateCbseGrade(parsed, maxScore) else "-"

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(stu.name, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(stu.loginId, style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont), color = SarthiColors.InkSubtle)
                                }
                                OutlinedTextField(
                                    value = raw,
                                    onValueChange = { scoreDrafts[stu.id] = it },
                                    label = { Text("Score") },
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    modifier = Modifier.width(88.dp),
                                )
                                StatusPill(
                                    text = grade,
                                    containerColor = if (grade == "E") SarthiColors.DangerBg else SarthiColors.GoldSoft,
                                    contentColor = if (grade == "E") SarthiColors.DangerText else SarthiColors.GoldDark,
                                )
                            }
                        }

                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .toggleable(
                                    value = notifyStudent,
                                    role = Role.Checkbox,
                                    onValueChange = { notifyStudent = it },
                                ),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(checked = notifyStudent, onCheckedChange = null)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("Publish marks notice directly to each student", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                        }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .toggleable(
                                    value = notifyClassTeacher,
                                    role = Role.Checkbox,
                                    onValueChange = { notifyClassTeacher = it },
                                ),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(checked = notifyClassTeacher, onCheckedChange = null)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("Copy Class Teacher on submission summary", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                        }

                        Button(
                            onClick = {
                                val maxScore = maxScoreText.toDoubleOrNull()?.takeIf { it > 0.0 } ?: 100.0
                                val entries = classStudents.mapNotNull { stu ->
                                    val txt = scoreDrafts[stu.id] ?: stu.marks.firstOrNull {
                                        it.subject.equals(marksSubject, ignoreCase = true) &&
                                            it.examName.equals(examName, ignoreCase = true)
                                    }?.score?.toString()
                                    val score = txt?.toDoubleOrNull()
                                    if (score != null) SubmitMarksEntry(stu.id, score.coerceIn(0.0, maxScore), maxScore) else null
                                }
                                onSubmitMarks(
                                    SubmitMarksRequest(
                                        schoolId = schoolId,
                                        className = marksClassName,
                                        section = marksSection,
                                        subject = marksSubject,
                                        examName = examName,
                                        notifyStudent = notifyStudent,
                                        notifyClassTeacher = notifyClassTeacher,
                                        entries = entries,
                                    )
                                ) { ok ->
                                    if (ok) scoreDrafts.clear()
                                }
                            },
                            enabled = !isSubmittingMarks,
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) {
                            if (isSubmittingMarks) {
                                CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Submitting Marks...")
                            } else {
                                Text("Submit Marks & Notify")
                            }
                        }
                    }
                }
            }
        } else {
            if (canWrite) {
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = if (editingAcademic != null) "Edit Academic Entry" else "Publish Academic Item",
                                style = MaterialTheme.typography.titleSmall,
                                color = SarthiColors.Navy,
                            )
                            if (editingAcademic != null) {
                                TextButton(onClick = {
                                    editingAcademic = null
                                    title = ""
                                    description = ""
                                    slot = ""
                                    dueDate = if (kind == "homework") tomorrowIsoDate() else ""
                                    published = true
                                    attachments = emptyList()
                                    pendingDeletedAttachmentKeys = emptyList()
                                    tableColumns = emptyList()
                                    tableRows = emptyList()
                                }) {
                                    Text("Cancel Edit")
                                }
                            }
                        }
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            val kindOptions = listOf(
                                "homework" to "Homework",
                                "timetable" to "Class Timetable",
                                "exam" to "Exam Timetable",
                            )
                            items(kindOptions) { (k, label) ->
                                FilterChip(
                                    selected = kind == k,
                                    onClick = {
                                        kind = k
                                        if (editingAcademic == null) {
                                            if (k == "homework" && dueDate.isBlank()) {
                                                dueDate = tomorrowIsoDate()
                                            }
                                            if (k == "homework") {
                                                tableColumns = emptyList()
                                                tableRows = emptyList()
                                            }
                                        }
                                    },
                                    label = { Text(label) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = SarthiColors.Navy,
                                        selectedLabelColor = Color.White,
                                    ),
                                )
                            }
                        }
                        SarthiDropdown(
                            label = if (sectionsEnabled) "Class & Section" else "Class",
                            selectedValue = pubClassKey,
                            options = allowedClassPairs.map { it to it },
                            onSelect = { pubClassKey = it },
                        )
                        SarthiDropdown(
                            label = "Subject",
                            selectedValue = pubSubject,
                            options = allowedSubjects.map { it to it },
                            onSelect = { pubSubject = it },
                        )
                        OutlinedTextField(
                            value = title,
                            onValueChange = { title = it },
                            label = { Text("Title / Homework Heading") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.Sentences,
                                imeAction = ImeAction.Next,
                            ),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = description,
                            onValueChange = { description = it },
                            label = { Text("Instructions / Description (optional)") },
                            minLines = 2,
                            maxLines = 4,
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.Sentences,
                                imeAction = ImeAction.Next,
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = slot,
                                onValueChange = { slot = it },
                                label = { Text("Date / Time Slot") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Right) }),
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedTextField(
                                value = dueDate,
                                onValueChange = { dueDate = it },
                                label = { Text("Due Date (YYYY-MM-DD)") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Number,
                                    imeAction = ImeAction.Done,
                                ),
                                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                                modifier = Modifier.weight(1f),
                            )
                        }

                        UnifiedFileUploaderBar(
                            label = "Add Attachment (Camera / Gallery / PDF)",
                            folder = "homework",
                            allowDocuments = true,
                            allowCrop = true,
                            onUploadBytes = { fileName, contentType, bytes, width, height, magicHex ->
                                vm?.uploadMediaToR2("homework", fileName, contentType, bytes, width, height, magicHex)
                                    ?: Result.failure(IllegalStateException("Upload service unavailable."))
                            },
                            onUploaded = { res ->
                                attachments = attachments + AcademicAttachment(
                                    key = res.key,
                                    name = res.fileName,
                                    url = res.url,
                                    contentType = res.contentType,
                                    size = res.size,
                                )
                            },
                        )

                        if (attachments.isNotEmpty()) {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Attached Files (${attachments.size})", style = MaterialTheme.typography.labelMedium, color = SarthiColors.Navy)
                                attachments.forEachIndexed { idx, att ->
                                    Surface(
                                        color = SarthiColors.SurfaceSubtle,
                                        shape = MaterialTheme.shapes.small,
                                        border = BorderStroke(1.dp, SarthiColors.Border),
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        ) {
                                            Icon(Icons.Outlined.AttachFile, contentDescription = null, tint = SarthiColors.Navy, modifier = Modifier.size(16.dp))
                                            Text(
                                                text = att.name.ifBlank { att.key.substringAfterLast('/') },
                                                style = MaterialTheme.typography.bodySmall,
                                                color = SarthiColors.Ink,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f),
                                            )
                                            IconButton(
                                                onClick = {
                                                    if (att.key.isNotBlank()) {
                                                        pendingDeletedAttachmentKeys = pendingDeletedAttachmentKeys + att.key
                                                    }
                                                    attachments = attachments.filterIndexed { i, _ -> i != idx }
                                                },
                                            ) {
                                                Icon(Icons.Outlined.Close, contentDescription = "Remove attachment", tint = SarthiColors.DangerText, modifier = Modifier.size(18.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        if (kind == "timetable" || kind == "exam") {
                            SpreadsheetTableEditorCard(
                                kind = kind,
                                columns = tableColumns,
                                rows = tableRows,
                                onColumnsChange = { newCols ->
                                    val oldSize = tableColumns.size
                                    tableColumns = newCols
                                    if (newCols.size > oldSize) {
                                        tableRows = tableRows.map { r -> r + List(newCols.size - oldSize) { "" } }
                                    } else if (newCols.size < oldSize) {
                                        tableRows = tableRows.map { r -> r.take(newCols.size) }
                                    }
                                },
                                onRowsChange = { tableRows = it },
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = if (published) "Status: Published" else "Status: Draft",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = SarthiColors.Navy,
                                )
                                Text(
                                    text = if (published) "Visible to students immediately" else "Hidden from students until published",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = SarthiColors.InkSubtle,
                                )
                            }
                            Switch(
                                checked = published,
                                onCheckedChange = { published = it },
                            )
                        }

                        Button(
                            onClick = {
                                val (cls, sec) = splitClassTag(pubClassKey, sectionsEnabled)
                                val resolvedSec = if (sectionsEnabled) sec.ifBlank { DEFAULT_SECTIONS.first() } else ""
                                if (vm != null) {
                                    vm.saveAcademicItem(
                                        (editingAcademic ?: AcademicItem()).copy(
                                            kind = kind,
                                            className = cls,
                                            section = resolvedSec,
                                            subject = pubSubject,
                                            title = title,
                                            description = description,
                                            dateOrSlot = slot,
                                            dueDate = dueDate.trim().ifBlank { if (kind == "homework") tomorrowIsoDate() else "" },
                                            published = published,
                                            attachments = attachments,
                                            tableColumns = if (kind == "timetable" || kind == "exam") tableColumns else emptyList(),
                                            tableRows = if (kind == "timetable" || kind == "exam") tableRows else emptyList(),
                                        )
                                    ) { ok ->
                                        if (ok) {
                                            pendingDeletedAttachmentKeys.forEach { key -> vm.deleteR2Object(key) }
                                            pendingDeletedAttachmentKeys = emptyList()
                                            editingAcademic = null
                                            title = ""
                                            description = ""
                                            slot = ""
                                            dueDate = if (kind == "homework") tomorrowIsoDate() else ""
                                            published = true
                                            attachments = emptyList()
                                            tableColumns = emptyList()
                                            tableRows = emptyList()
                                        }
                                    }
                                } else {
                                    onPublish(kind, cls, resolvedSec, pubSubject, title, slot) { ok ->
                                        if (ok) {
                                            title = ""
                                            slot = ""
                                        }
                                    }
                                }
                            },
                            enabled = !isPublishingAcademic && title.isNotBlank() && pubSubject.isNotBlank(),
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) {
                            if (isPublishingAcademic) {
                                CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Saving...")
                            } else {
                                Text(
                                    when {
                                        !published && editingAcademic != null -> "Update Draft"
                                        !published -> "Save Draft"
                                        editingAcademic != null -> "Update Academic Entry"
                                        else -> "Publish to Class"
                                    }
                                )
                            }
                        }
                    }
                }
            }
            if (snapshot.academics.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Outlined.Assignment,
                    title = "No Homework or Exams Yet",
                    message = "Published homework, exam schedules, and timetables will appear here.",
                )
            } else {
                if (snapshot.academics.size > 40) {
                    Text(
                        text = "Showing 40 of ${snapshot.academics.size} entries",
                        style = MaterialTheme.typography.labelSmall,
                        color = SarthiColors.InkMuted,
                    )
                }
                snapshot.academics.take(40).forEach { ac ->
                val isDeleting = "academics_del_${ac.id}" in busyKeys || "acd_del_${ac.id}" in busyKeys
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                val kindLabel = when (ac.kind.lowercase()) {
                                    "timetable" -> "TIMETABLE"
                                    "exam" -> "EXAM TIMETABLE"
                                    else -> "HOMEWORK"
                                }
                                StatusPill(kindLabel, SarthiColors.GoldSoft, SarthiColors.GoldDark)
                                if (!ac.published) {
                                    StatusPill("DRAFT", SarthiColors.WarningBg, SarthiColors.WarningText)
                                } else if (ac.kind.equals("homework", ignoreCase = true) && isAcademicPastDue(ac.dueDate, todayDateKey)) {
                                    StatusPill("Past Due", SarthiColors.DangerBg, SarthiColors.DangerText)
                                }
                                if (ac.tableColumns.isNotEmpty() && ac.tableRows.isNotEmpty()) {
                                    StatusPill("Table ${ac.tableColumns.size}×${ac.tableRows.size}", SarthiColors.InfoBg, SarthiColors.InfoText)
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    formatClassLabel(ac.className, ac.section, sectionsEnabled),
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                )
                                if (canWrite) {
                                    IconButton(
                                        onClick = {
                                            editingAcademic = ac
                                            kind = ac.kind
                                            pubClassKey = formatClassLabel(ac.className, ac.section, sectionsEnabled)
                                            pubSubject = ac.subject
                                            title = ac.title
                                            description = ac.description
                                            slot = ac.dateOrSlot
                                            dueDate = ac.dueDate
                                            published = ac.published
                                            attachments = ac.attachments
                                            pendingDeletedAttachmentKeys = emptyList()
                                            tableColumns = ac.tableColumns
                                            tableRows = ac.tableRows
                                        },
                                    ) {
                                        Icon(Icons.Outlined.Edit, contentDescription = "Edit academic entry", tint = SarthiColors.Navy, modifier = Modifier.size(18.dp))
                                    }
                                    IconButton(
                                        onClick = { pendingDeleteAcademic = ac },
                                        enabled = !isDeleting,
                                    ) {
                                        Icon(Icons.Outlined.DeleteOutline, contentDescription = "Delete academic entry", tint = SarthiColors.DangerText, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                        }
                        Text(ac.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                        Text(
                            buildString {
                                append("${ac.subject} · ${ac.dateOrSlot}")
                                if (ac.dueDate.isNotBlank()) append(" · Due ${ac.dueDate}")
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkMuted,
                        )
                        if (ac.description.isNotBlank()) {
                            Text(ac.description, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle, maxLines = 3, overflow = TextOverflow.Ellipsis)
                        }
                        if (ac.attachments.isNotEmpty()) {
                            Text(
                                text = "${ac.attachments.size} attachment(s): ${ac.attachments.joinToString(", ") { it.name.ifBlank { "file" } }}",
                                style = MaterialTheme.typography.labelSmall,
                                color = SarthiColors.GoldDark,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        if (ac.tableColumns.isNotEmpty() && ac.tableRows.isNotEmpty()) {
                            Spacer(modifier = Modifier.height(4.dp))
                            AcademicSpreadsheetTable(
                                columns = ac.tableColumns,
                                rows = ac.tableRows,
                            )
                        }
                    }
                }
                }
            }
        }
    }

    pendingDeleteAcademic?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDeleteAcademic = null },
            title = { Text("Delete Academic Entry?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Delete \"${target.title}\" for ${formatClassLabel(target.className, target.section, sectionsEnabled)}? Students will no longer see it.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingDeleteAcademic = null
                        vm?.deleteCollectionRecord("academics", target.id, target.title)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.DangerText, contentColor = Color.White),
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteAcademic = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }
}

@Composable
internal fun AcademicSpreadsheetTable(
    columns: List<String>,
    rows: List<List<String>>,
    modifier: Modifier = Modifier,
) {
    val cleanCols = columns.map { it.ifBlank { "Column" } }
    if (cleanCols.isEmpty()) return
    val scrollState = rememberScrollState()
    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, SarthiColors.Border),
        modifier = modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.horizontalScroll(scrollState)) {
            Row(modifier = Modifier.background(SarthiColors.Navy)) {
                cleanCols.forEach { header ->
                    Text(
                        text = header,
                        style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                        color = Color.White,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .width(120.dp)
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                    )
                }
            }
            if (rows.isEmpty()) {
                Text(
                    text = "No rows added yet.",
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.InkSubtle,
                    modifier = Modifier.padding(10.dp),
                )
            } else {
                rows.forEachIndexed { rowIdx, row ->
                    val rowBg = if (rowIdx % 2 == 0) SarthiColors.SurfaceWhite else SarthiColors.SurfaceSubtle
                    Row(modifier = Modifier.background(rowBg)) {
                        cleanCols.indices.forEach { colIdx ->
                            Text(
                                text = row.getOrNull(colIdx).orEmpty().ifBlank { "—" },
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.Ink,
                                modifier = Modifier
                                    .width(120.dp)
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                            )
                        }
                    }
                    if (rowIdx < rows.lastIndex) {
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            }
        }
    }
}

@Composable
private fun SpreadsheetTableEditorCard(
    kind: String,
    columns: List<String>,
    rows: List<List<String>>,
    onColumnsChange: (List<String>) -> Unit,
    onRowsChange: (List<List<String>>) -> Unit,
) {
    val defaultCols = if (kind == "exam") listOf("Date", "Time", "Subject") else listOf("Day", "Time", "Subject")
    val hasTable = columns.isNotEmpty()
    val scrollState = rememberScrollState()

    Surface(
        color = SarthiColors.SurfaceSubtle,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, SarthiColors.Border),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Outlined.TableChart, contentDescription = null, tint = SarthiColors.Navy, modifier = Modifier.size(18.dp))
                    Text(
                        text = if (kind == "exam") "Exam Timetable Grid" else "Timetable Spreadsheet Grid",
                        style = MaterialTheme.typography.labelLarge,
                        color = SarthiColors.Navy,
                    )
                }
                if (!hasTable) {
                    OutlinedButton(
                        onClick = {
                            onColumnsChange(defaultCols)
                            onRowsChange(listOf(List(defaultCols.size) { "" }, List(defaultCols.size) { "" }))
                        },
                    ) {
                        Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Add Table")
                    }
                } else {
                    TextButton(
                        onClick = {
                            onColumnsChange(emptyList())
                            onRowsChange(emptyList())
                        },
                    ) {
                        Text("Clear Table", color = SarthiColors.DangerText)
                    }
                }
            }

            if (!hasTable) {
                Text(
                    text = "Optional: add an interactive spreadsheet table alongside PDF/image attachments.",
                    style = MaterialTheme.typography.labelSmall,
                    color = SarthiColors.InkSubtle,
                )
            } else {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    item {
                        OutlinedButton(
                            onClick = {
                                if (columns.size < 8) {
                                    onColumnsChange(columns + "Col ${columns.size + 1}")
                                }
                            },
                            enabled = columns.size < 8,
                        ) {
                            Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Column")
                        }
                    }
                    item {
                        OutlinedButton(
                            onClick = {
                                if (columns.size > 1) {
                                    onColumnsChange(columns.dropLast(1))
                                }
                            },
                            enabled = columns.size > 1,
                        ) {
                            Icon(Icons.Outlined.Remove, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Column")
                        }
                    }
                    item {
                        OutlinedButton(
                            onClick = {
                                onRowsChange(rows + listOf(List(columns.size) { "" }))
                            },
                        ) {
                            Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(15.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Row")
                        }
                    }
                }

                Column(
                    modifier = Modifier.horizontalScroll(scrollState),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    // Editable header row
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        columns.forEachIndexed { colIdx, colTitle ->
                            OutlinedTextField(
                                value = colTitle,
                                onValueChange = { updated ->
                                    onColumnsChange(columns.toMutableList().also { list -> list[colIdx] = updated })
                                },
                                label = { Text("Header ${colIdx + 1}") },
                                singleLine = true,
                                modifier = Modifier.width(128.dp),
                            )
                        }
                        Spacer(modifier = Modifier.width(40.dp))
                    }
                    // Editable data rows
                    rows.forEachIndexed { rowIdx, row ->
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            columns.indices.forEach { colIdx ->
                                val cellVal = row.getOrNull(colIdx).orEmpty()
                                OutlinedTextField(
                                    value = cellVal,
                                    onValueChange = { updated ->
                                        val nextRows = rows.toMutableList()
                                        val nextRow = columns.indices.map { c ->
                                            if (c == colIdx) updated else row.getOrNull(c).orEmpty()
                                        }
                                        nextRows[rowIdx] = nextRow
                                        onRowsChange(nextRows)
                                    },
                                    placeholder = { Text(columns[colIdx], maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                    singleLine = true,
                                    modifier = Modifier.width(128.dp),
                                )
                            }
                            IconButton(
                                onClick = {
                                    onRowsChange(rows.filterIndexed { i, _ -> i != rowIdx })
                                },
                                modifier = Modifier.size(40.dp),
                            ) {
                                Icon(
                                    Icons.Outlined.DeleteOutline,
                                    contentDescription = "Remove row ${rowIdx + 1}",
                                    tint = SarthiColors.DangerText,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }
                    }
                }

                Text(
                    text = "Live Preview",
                    style = MaterialTheme.typography.labelMedium,
                    color = SarthiColors.Navy,
                )
                AcademicSpreadsheetTable(
                    columns = columns,
                    rows = rows,
                )
            }
        }
    }
}

@Composable
fun NoticesModule(
    snapshot: ErpSnapshot,
    isPublishing: Boolean = false,
    currentUserName: String?,
    canWrite: Boolean,
    onPublish: (title: String, body: String, audience: String, target: String, onResult: (Boolean) -> Unit) -> Unit,
) {
    val vm = rememberSarthiViewModel()
    val sectionsEnabled = snapshot.settings.areSectionsEnabled()
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    var rawAudience by remember { mutableStateOf("everyone") }
    val audience = if (!sectionsEnabled && rawAudience == "section") "class" else rawAudience
    var targetValue by remember { mutableStateOf("") }
    var studentFilterClass by remember { mutableStateOf("") }
    var pendingDeleteNotice by remember { mutableStateOf<NoticeRecord?>(null) }

    val classOptions = remember(snapshot.classes, snapshot.students, currentUserName) {
        val names = (snapshot.classes.map { it.name } + snapshot.students.map { it.className }).filter { it.isNotBlank() }.distinct().sorted()
        names.map { name ->
            val matching = snapshot.classes.firstOrNull { it.name == name }
            val ct = matching?.teacherName.orEmpty()
            val mine = !currentUserName.isNullOrBlank() && ct.equals(currentUserName, ignoreCase = true)
            val label = buildString {
                append(name)
                if (ct.isNotBlank()) append(" · $ct")
                if (mine) append(" (Your Class)")
            }
            name to label
        }
    }

    val sectionOptions = remember(snapshot.classes, snapshot.students, currentUserName, sectionsEnabled) {
        val pairs = (snapshot.classes.map { formatClassLabel(it.name, it.section, sectionsEnabled) } +
            snapshot.students.map { formatClassLabel(it.className, it.section, sectionsEnabled) })
            .filter { it.isNotBlank() && it != "-" }.distinct().sorted()
        pairs.map { pair ->
            val ct = snapshot.classes.firstOrNull { formatClassLabel(it.name, it.section, sectionsEnabled) == pair }?.teacherName.orEmpty()
            val mine = !currentUserName.isNullOrBlank() && ct.equals(currentUserName, ignoreCase = true)
            pair to (if (mine) "$pair (Your Class)" else if (ct.isNotBlank()) "$pair · $ct" else pair)
        }
    }

    val studentOptions = remember(snapshot.students, studentFilterClass, sectionsEnabled) {
        val filtered = if (studentFilterClass.isBlank()) snapshot.students
        else snapshot.students.filter { it.className == studentFilterClass }
        filtered.map { it.loginId to "${it.name} · ${formatClassLabel(it.className, it.section, sectionsEnabled)} (${it.loginId})" }
    }

    val audienceChips = remember(sectionsEnabled) {
        buildList {
            add("everyone" to "Whole School")
            add("class" to "Class")
            if (sectionsEnabled) add("section" to "Section")
            add("student" to "Specific Student")
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (canWrite) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Publish Notice / Circular", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    OutlinedTextField(
                        value = title,
                        onValueChange = { title = it },
                        label = { Text("Notice Title") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Sentences,
                            imeAction = ImeAction.Next,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = body,
                        onValueChange = { body = it },
                        label = { Text("Message") },
                        minLines = 2,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Sentences,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(audienceChips) { (key, label) ->
                            FilterChip(
                                selected = audience == key,
                                onClick = {
                                    rawAudience = key
                                    targetValue = when (key) {
                                        "class" -> classOptions.firstOrNull()?.first.orEmpty()
                                        "section" -> sectionOptions.firstOrNull()?.first.orEmpty()
                                        "student" -> studentOptions.firstOrNull()?.first.orEmpty()
                                        else -> ""
                                    }
                                },
                                label = { Text(label) },
                            )
                        }
                    }

                    when (audience) {
                        "class" -> {
                            SarthiDropdown(
                                label = "Target Class",
                                selectedValue = targetValue,
                                options = classOptions,
                                onSelect = { targetValue = it },
                            )
                        }
                        "section" -> {
                            SarthiDropdown(
                                label = "Target Class & Section",
                                selectedValue = targetValue,
                                options = sectionOptions,
                                onSelect = { targetValue = it },
                            )
                        }
                        "student" -> {
                            SarthiDropdown(
                                label = "Filter by Class (optional)",
                                selectedValue = studentFilterClass,
                                options = listOf("" to "All Classes") + classOptions,
                                onSelect = {
                                    studentFilterClass = it
                                    targetValue = ""
                                },
                            )
                            SarthiDropdown(
                                label = "Select Student",
                                selectedValue = targetValue,
                                options = studentOptions,
                                onSelect = { targetValue = it },
                            )
                        }
                    }

                    Button(
                        onClick = {
                            onPublish(title, body, audience, targetValue) { ok ->
                                if (ok) {
                                    title = ""
                                    body = ""
                                }
                            }
                        },
                        enabled = !isPublishing && title.isNotBlank() && body.isNotBlank() && (audience == "everyone" || targetValue.isNotBlank()),
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    ) {
                        if (isPublishing) {
                            CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("Publishing...")
                        } else {
                            Text("Publish Notice")
                        }
                    }
                }
            }
        }
        if (snapshot.notices.isEmpty()) {
            EmptyStateCard(
                icon = Icons.Outlined.Campaign,
                title = "No Notices Published",
                message = "Circulars and announcements sent to classes or families will appear here.",
            )
        } else {
            if (snapshot.notices.size > 25) {
                Text(
                    text = "Showing 25 of ${snapshot.notices.size} notices",
                    style = MaterialTheme.typography.labelSmall,
                    color = SarthiColors.InkMuted,
                )
            }
            snapshot.notices.take(25).forEach { n ->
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
                        Text(
                            n.title,
                            style = MaterialTheme.typography.titleSmall,
                            color = SarthiColors.Navy,
                            modifier = Modifier.weight(1f),
                        )
                        if (canWrite) {
                            IconButton(onClick = { pendingDeleteNotice = n }) {
                                Icon(Icons.Outlined.Delete, contentDescription = "Delete notice", tint = SarthiColors.DangerText, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(n.body, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                    Spacer(modifier = Modifier.height(4.dp))
                    val displayAudience = if (!sectionsEnabled && n.audience == "section") "class" else n.audience
                    val displayTarget = if (!sectionsEnabled && n.audience in setOf("class", "section")) {
                        splitClassTag(n.targetValue, false).first
                    } else n.targetValue
                    Text(
                        "Audience: $displayAudience${if (displayTarget.isNotBlank()) " ($displayTarget)" else ""} · ${n.scheduledAt}",
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                        color = SarthiColors.InkSubtle,
                    )
                }
            }
            }
        }
    }

    pendingDeleteNotice?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDeleteNotice = null },
            title = { Text("Delete Notice?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Permanently delete \"${target.title}\"? Students and staff will no longer see it.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingDeleteNotice = null
                        vm?.deleteCollectionRecord("notices", target.id, target.title)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.DangerText, contentColor = Color.White),
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteNotice = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }
}

private val InventoryKindOptions = listOf(
    "book_set" to "Book Set",
    "book" to "Book",
    "stationery" to "Stationery",
    "uniform" to "Uniform",
    "library_book" to "Library Book",
    "asset" to "Lab / Asset",
)

@Composable
fun InventoryModule(
    snapshot: ErpSnapshot,
    canWrite: Boolean = true,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = remember(context) { (context.applicationContext as? SarthiApplication)?.container?.repository }
    val vm = rememberSarthiViewModel()
    val vmState = vm?.uiState?.collectAsState()?.value

    var pendingDelete by remember { mutableStateOf<InventoryItem?>(null) }
    var showFormDialog by remember { mutableStateOf(false) }
    var editingItem by remember { mutableStateOf<InventoryItem?>(null) }
    var feedback by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    var stockBusyId by remember { mutableStateOf<String?>(null) }

    var formKind by remember { mutableStateOf("book_set") }
    var formSku by remember { mutableStateOf("") }
    var formTitle by remember { mutableStateOf("") }
    var formClassTag by remember { mutableStateOf("All Grades") }
    var formPrice by remember { mutableStateOf("") }
    var formStock by remember { mutableStateOf("10") }
    var formError by remember { mutableStateOf<String?>(null) }
    var skuError by remember { mutableStateOf<String?>(null) }
    var titleError by remember { mutableStateOf<String?>(null) }
    var priceError by remember { mutableStateOf<String?>(null) }
    var stockError by remember { mutableStateOf<String?>(null) }
    var isSaving by remember { mutableStateOf(false) }

    fun openCreateDialog() {
        editingItem = null
        formKind = "book_set"
        formSku = ""
        formTitle = ""
        formClassTag = "All Grades"
        formPrice = ""
        formStock = "10"
        formError = null
        skuError = null
        titleError = null
        priceError = null
        stockError = null
        showFormDialog = true
    }

    fun openEditDialog(item: InventoryItem) {
        editingItem = item
        formKind = item.kind.ifBlank { "book_set" }
        formSku = item.sku
        formTitle = item.title
        formClassTag = item.classTag.ifBlank { "All Grades" }
        formPrice = if (item.price % 1.0 == 0.0) item.price.toInt().toString() else item.price.toString()
        formStock = item.stock.toString()
        formError = null
        skuError = null
        titleError = null
        priceError = null
        stockError = null
        showFormDialog = true
    }

    fun saveItem() {
        val cleanTitle = formTitle.trim()
        val cleanSku = formSku.trim().uppercase()
        val rawPrice = formPrice.trim()
        val rawStock = formStock.trim()
        val parsedPrice = if (rawPrice.isEmpty()) 0.0 else rawPrice.toDoubleOrNull()
        val parsedStock = if (rawStock.isEmpty()) 0 else rawStock.toIntOrNull()

        skuError = if (cleanSku.isEmpty()) "SKU is required." else null
        titleError = if (cleanTitle.isEmpty()) "Item title is required." else null
        priceError = when {
            parsedPrice == null -> "Enter a valid price."
            parsedPrice < 0.0 -> "Price cannot be negative."
            else -> null
        }
        stockError = when {
            parsedStock == null -> "Enter a valid whole number."
            parsedStock < 0 -> "Stock cannot be negative."
            else -> null
        }
        if (skuError != null || titleError != null || priceError != null || stockError != null ||
            parsedPrice == null || parsedStock == null
        ) {
            formError = "Please fix the highlighted fields."
            return
        }
        val token = vmState?.staffSession?.idToken
        if (repo == null || token.isNullOrBlank()) {
            formError = "Sign in required to save inventory items."
            return
        }
        val existing = editingItem
        val record = if (existing != null) {
            existing.copy(
                kind = formKind,
                sku = cleanSku,
                title = cleanTitle,
                classTag = formClassTag.trim().ifBlank { "All Grades" },
                price = parsedPrice,
                stock = parsedStock,
            )
        } else {
            InventoryItem(
                id = "inv-${System.currentTimeMillis()}",
                schoolId = snapshot.settings.schoolId.ifBlank { "success-sarthi" },
                kind = formKind,
                sku = cleanSku,
                title = cleanTitle,
                classTag = formClassTag.trim().ifBlank { "All Grades" },
                price = parsedPrice,
                stock = parsedStock,
            )
        }
        scope.launch {
            isSaving = true
            formError = null
            feedback = null
            try {
                repo.upsertRecords(token, "inventory", listOf(record), InventoryItem.serializer())
                val actionLabel = if (existing == null) "Added" else "Updated"
                feedback = "$actionLabel \"${record.title}\"." to false
                showFormDialog = false
                editingItem = null
                vm?.refreshStaffWorkspace(token)
            } catch (e: Exception) {
                formError = e.message ?: "Failed to save inventory item."
            } finally {
                isSaving = false
            }
        }
    }

    fun adjustStock(item: InventoryItem, delta: Int) {
        val nextStock = (item.stock + delta).coerceAtLeast(0)
        if (nextStock == item.stock) return
        val token = vmState?.staffSession?.idToken
        if (repo == null || token.isNullOrBlank()) {
            feedback = "Sign in required to update stock for ${item.title}." to true
            return
        }
        val updated = item.copy(stock = nextStock)
        scope.launch {
            stockBusyId = item.id
            feedback = null
            try {
                repo.upsertRecords(token, "inventory", listOf(updated), InventoryItem.serializer())
                feedback = "Updated stock for \"${item.title}\" to $nextStock." to false
                vm?.refreshStaffWorkspace(token)
            } catch (e: Exception) {
                feedback = (e.message ?: "Failed to update stock for ${item.title}.") to true
            } finally {
                stockBusyId = null
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Inventory, Library & Assets (${snapshot.inventory.size})",
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                    color = SarthiColors.Navy,
                )
                Text(
                    text = "Books, uniforms, stationery, and lab assets",
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.InkSubtle,
                )
            }
            if (canWrite) {
                Button(
                    onClick = { openCreateDialog() },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SarthiColors.Navy,
                        contentColor = Color.White,
                    ),
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Add Item")
                }
            }
        }

        feedback?.let { (msg, isError) ->
            InlineNoticeBanner(message = msg, isSuccess = !isError, isError = isError)
        }

        if (snapshot.inventory.isEmpty()) {
            EmptyStateCard(
                icon = Icons.Outlined.Inventory2,
                title = "No Inventory Items",
                message = "Books, uniforms, stationery, and library items appear here.",
            )
        } else {
            snapshot.inventory.forEach { item ->
                val isItemBusy = stockBusyId == item.id ||
                    "inventory_del_${item.id}" in (vmState?.busyKeys ?: emptySet())
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.Top,
                        ) {
                            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                Text(item.title, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                                Text(
                                    buildString {
                                        append(item.sku)
                                        append(" · ")
                                        append(item.kind.replace('_', ' '))
                                        if (item.classTag.isNotBlank()) {
                                            append(" · ")
                                            append(item.classTag)
                                        }
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = SarthiColors.InkSubtle,
                                )
                                if (!item.issuedTo.isNullOrBlank()) {
                                    Text(
                                        text = "Issued to ${item.issuedTo} · Due ${item.dueDate.orEmpty()} · Fine ${formatInr(item.fineAmount ?: 0.0)}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = SarthiColors.GoldDark,
                                    )
                                }
                            }
                            Text(
                                formatInr(item.price),
                                style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = SarthiColors.Navy,
                            )
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (canWrite) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Text(
                                        text = "Stock",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = SarthiColors.InkMuted,
                                    )
                                    IconButton(
                                        onClick = { adjustStock(item, -1) },
                                        enabled = !isItemBusy && item.stock > 0,
                                        modifier = Modifier.size(36.dp),
                                    ) {
                                        Icon(
                                            Icons.Outlined.Remove,
                                            contentDescription = "Decrease stock for ${item.title}",
                                            tint = if (item.stock > 0 && !isItemBusy) SarthiColors.Navy else SarthiColors.InkSubtle,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                    Text(
                                        text = "${item.stock}",
                                        style = MaterialTheme.typography.labelLarge.copy(fontFamily = JetBrainsMonoFont),
                                        color = SarthiColors.Ink,
                                    )
                                    IconButton(
                                        onClick = { adjustStock(item, 1) },
                                        enabled = !isItemBusy,
                                        modifier = Modifier.size(36.dp),
                                    ) {
                                        Icon(
                                            Icons.Outlined.Add,
                                            contentDescription = "Increase stock for ${item.title}",
                                            tint = if (!isItemBusy) SarthiColors.Navy else SarthiColors.InkSubtle,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                }
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    IconButton(
                                        onClick = { openEditDialog(item) },
                                        enabled = !isItemBusy,
                                        modifier = Modifier.size(36.dp),
                                    ) {
                                        Icon(
                                            Icons.Outlined.Edit,
                                            contentDescription = "Edit ${item.title}",
                                            tint = SarthiColors.Navy,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                    IconButton(
                                        onClick = { pendingDelete = item },
                                        enabled = !isItemBusy,
                                        modifier = Modifier.size(36.dp),
                                    ) {
                                        Icon(
                                            Icons.Outlined.Delete,
                                            contentDescription = "Delete ${item.title}",
                                            tint = SarthiColors.DangerText,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                }
                            } else {
                                Text(
                                    text = "Stock ${item.stock}",
                                    style = MaterialTheme.typography.labelMedium.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showFormDialog) {
        AlertDialog(
            onDismissRequest = {
                if (!isSaving) {
                    showFormDialog = false
                    editingItem = null
                }
            },
            title = {
                Text(
                    text = if (editingItem == null) "Add Inventory Item" else "Edit Inventory Item",
                    color = SarthiColors.Navy,
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    SarthiDropdown(
                        label = "Category",
                        selectedValue = formKind,
                        options = InventoryKindOptions,
                        onSelect = { if (!isSaving) formKind = it },
                    )
                    OutlinedTextField(
                        value = formSku,
                        onValueChange = {
                            formSku = it
                            skuError = null
                            formError = null
                        },
                        label = { Text("SKU") },
                        isError = skuError != null,
                        supportingText = skuError?.let { msg -> { Text(msg, color = SarthiColors.DangerText) } },
                        singleLine = true,
                        enabled = !isSaving,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Characters,
                            imeAction = ImeAction.Next,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = formTitle,
                        onValueChange = {
                            formTitle = it
                            titleError = null
                            formError = null
                        },
                        label = { Text("Item Title") },
                        isError = titleError != null,
                        supportingText = titleError?.let { msg -> { Text(msg, color = SarthiColors.DangerText) } },
                        singleLine = true,
                        enabled = !isSaving,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Words,
                            imeAction = ImeAction.Next,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = formClassTag,
                        onValueChange = { formClassTag = it },
                        label = { Text("Class Tag") },
                        placeholder = { Text("All Grades") },
                        singleLine = true,
                        enabled = !isSaving,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = formPrice,
                            onValueChange = {
                                formPrice = it
                                priceError = null
                                formError = null
                            },
                            label = { Text("Price (₹)") },
                            isError = priceError != null,
                            supportingText = priceError?.let { msg -> { Text(msg, color = SarthiColors.DangerText) } },
                            singleLine = true,
                            enabled = !isSaving,
                            textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Decimal,
                                imeAction = ImeAction.Next,
                            ),
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedTextField(
                            value = formStock,
                            onValueChange = {
                                formStock = it.filter { ch -> ch.isDigit() }
                                stockError = null
                                formError = null
                            },
                            label = { Text("Stock") },
                            isError = stockError != null,
                            supportingText = stockError?.let { msg -> { Text(msg, color = SarthiColors.DangerText) } },
                            singleLine = true,
                            enabled = !isSaving,
                            textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Number,
                                imeAction = ImeAction.Done,
                            ),
                            modifier = Modifier.weight(0.8f),
                        )
                    }
                    formError?.let { err ->
                        Text(
                            text = err,
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.DangerText,
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = { saveItem() },
                    enabled = !isSaving,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SarthiColors.Navy,
                        contentColor = Color.White,
                    ),
                ) {
                    if (isSaving) {
                        CircularProgressIndicator(
                            strokeWidth = 2.dp,
                            color = Color.White,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text("Saving...")
                    } else {
                        Text(if (editingItem == null) "Add Item" else "Save Item")
                    }
                }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        showFormDialog = false
                        editingItem = null
                    },
                    enabled = !isSaving,
                ) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }

    pendingDelete?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            title = { Text("Delete inventory item?", color = SarthiColors.Navy) },
            text = { Text("Remove \"${target.title}\" (${target.sku}) permanently from inventory? This cannot be undone.") },
            confirmButton = {
                Button(
                    onClick = {
                        val deleteId = target.id.ifBlank { target.sku }
                        pendingDelete = null
                        vm?.deleteCollectionRecord("inventory", deleteId, target.title) { ok, err ->
                            feedback = if (ok) {
                                "Deleted \"${target.title}\"." to false
                            } else {
                                (err ?: "Failed to delete \"${target.title}\".") to true
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SarthiColors.DangerText,
                        contentColor = Color.White,
                    ),
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDelete = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }
}

@Composable
fun AdminUsersModule(
    adminConsole: AdminConsoleData?,
    busyKeys: Set<String> = emptySet(),
    isOwner: Boolean,
    onUpdateUserRole: (targetUserId: String, role: String, approvalStatus: String) -> Unit,
) {
    if (adminConsole == null) {
        EmptyStateCard(Icons.Outlined.Shield, "Admin Console Unavailable", "Pull refresh to load user profiles and role logs.")
        return
    }
    if (adminConsole.users.isEmpty()) {
        EmptyStateCard(Icons.Outlined.Shield, "No Registered Users", "Staff and parent accounts that sign in with Google will appear here.")
        return
    }
    var pendingRoleChange by remember { mutableStateOf<Triple<String, String, String>?>(null) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        adminConsole.users.forEach { u ->
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(u.displayName, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                            Text(u.email ?: u.id, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                        }
                        StatusPill(
                            u.role.uppercase(),
                            if (u.approvalStatus == "approved") SarthiColors.SuccessBg else SarthiColors.GoldSoft,
                            if (u.approvalStatus == "approved") SarthiColors.SuccessText else SarthiColors.GoldDark,
                        )
                    }
                    if (isOwner && u.isProtectedAdmin != true) {
                        val isUpdatingRole = "user_role_${u.id}" in busyKeys
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(AssignableRole.entries) { r ->
                                val alreadyAssigned = u.role.equals(r.wireValue, ignoreCase = true) && u.approvalStatus == "approved"
                                FilterChip(
                                    selected = alreadyAssigned,
                                    onClick = {
                                        if (!alreadyAssigned) {
                                            pendingRoleChange = Triple(u.id, u.displayName, r.wireValue)
                                        }
                                    },
                                    enabled = !isUpdatingRole,
                                    label = { Text(r.wireValue.replaceFirstChar { it.uppercase() }) },
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    pendingRoleChange?.let { (userId, displayName, newRole) ->
        val roleLabel = newRole.replaceFirstChar { it.uppercase() }
        SarthiConfirmBottomSheet(
            title = "Change User Role?",
            message = "Assign the \"$roleLabel\" role to $displayName? This immediately updates their access permissions.",
            confirmLabel = "Confirm",
            isDestructive = false,
            onConfirm = {
                pendingRoleChange = null
                onUpdateUserRole(userId, newRole, "approved")
            },
            onDismiss = { pendingRoleChange = null },
        )
    }
}

@Composable
fun CloudScopeSettingsModule(
    state: SarthiUiState,
    isSaving: Boolean = false,
    settings: SchoolSettings,
    students: List<StudentRecord>,
    onSaveSettings: (SchoolSettings, onResult: (Boolean) -> Unit) -> Unit,
    onPingHealth: () -> Unit,
) {
    val vm = rememberSarthiViewModel()
    var schoolIdText by remember(settings) { mutableStateOf(settings.schoolId) }
    var tenantIdUnlocked by remember { mutableStateOf(false) }
    var schoolName by remember(settings) { mutableStateOf(settings.schoolName) }
    var academicSession by remember(settings) { mutableStateOf(settings.academicSession ?: "2026–27") }
    var heroBadgeText by remember(settings) { mutableStateOf(settings.heroBadgeText.orEmpty()) }
    var schoolTagline by remember(settings) { mutableStateOf(settings.schoolTagline.orEmpty()) }
    var schoolAddress by remember(settings) { mutableStateOf(settings.schoolAddress.orEmpty()) }
    var schoolPhones by remember(settings) {
        val initial = settings.schoolPhones.map { it.trim() }.filter { it.isNotBlank() }
        mutableStateOf(
            when {
                initial.isNotEmpty() -> initial
                !settings.schoolPhone.isNullOrBlank() -> listOf(settings.schoolPhone.trim())
                else -> listOf("")
            }
        )
    }
    var schoolEmail by remember(settings) { mutableStateOf(settings.schoolEmail.orEmpty()) }
    var schoolLogoUrl by remember(settings) { mutableStateOf(settings.schoolLogoUrl.orEmpty()) }
    var libraryCountDisplay by remember(settings) { mutableStateOf(settings.libraryCountDisplay ?: "") }
    var showTopperBanner by remember(settings) { mutableStateOf(settings.showTopperBanner ?: true) }
    var featuredTopperId by remember(settings) { mutableStateOf(settings.featuredTopperStudentId.orEmpty()) }
    var cutoffTime by remember(settings) { mutableStateOf(settings.cutoffTime) }
    var prefix by remember(settings) { mutableStateOf(settings.studentIdPrefix) }
    var nextSeq by remember(settings) { mutableStateOf(settings.studentIdNextSeq.toString()) }
    var padding by remember(settings) { mutableStateOf(settings.studentIdPadding.toString()) }
    var suffix by remember(settings) { mutableStateOf(settings.studentIdSuffix) }
    var hasCoaching by remember(settings) { mutableStateOf(settings.hasCoaching == true) }
    var sectionsEnabled by remember(settings) { mutableStateOf(settings.areSectionsEnabled()) }
    var coachingPrefix by remember(settings) { mutableStateOf(settings.coachingIdPrefix ?: "SC-2026-") }
    var coachingNextSeq by remember(settings) { mutableStateOf((settings.coachingIdNextSeq ?: 1).toString()) }
    var coachingPadding by remember(settings) { mutableStateOf((settings.coachingIdPadding ?: 3).toString()) }
    var coachingSuffix by remember(settings) { mutableStateOf(settings.coachingIdSuffix ?: "") }
    var bucket by remember(settings) { mutableStateOf(settings.r2BucketName) }

    val topperOptions = remember(students, sectionsEnabled) {
        listOf("" to "Automatic (Highest %)") + students.map { it.id to "${it.name} · ${formatClassLabel(it.className, it.section, sectionsEnabled)}" }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // School Identity, Website Content & Topper Banner
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("School Identity, Website & Topper Banner", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                UnifiedFileUploaderBar(
                    label = "School Logo",
                    folder = "logo",
                    allowDocuments = false,
                    allowCrop = true,
                    defaultAspectRatio = 1f,
                    currentUrl = schoolLogoUrl.takeIf { it.isNotBlank() },
                    currentName = if (schoolLogoUrl.isNotBlank()) "Current School Logo" else null,
                    onUploadBytes = { fileName, contentType, bytes, width, height, magicHex ->
                        vm?.uploadMediaToR2("logo", fileName, contentType, bytes, width, height, magicHex)
                            ?: Result.failure(IllegalStateException("Upload service unavailable."))
                    },
                    onUploaded = { res -> schoolLogoUrl = res.url },
                    onRemove = { schoolLogoUrl = "" },
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(value = schoolName, onValueChange = { schoolName = it }, label = { Text("School Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = academicSession, onValueChange = { academicSession = it }, label = { Text("Session") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = libraryCountDisplay, onValueChange = { libraryCountDisplay = it }, label = { Text("Library Books") }, singleLine = true, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(value = heroBadgeText, onValueChange = { heroBadgeText = it }, label = { Text("Hero Badge (e.g., Admissions 2027–28)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = schoolTagline, onValueChange = { schoolTagline = it }, label = { Text("School Tagline / Mission") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(
                    value = schoolAddress,
                    onValueChange = { schoolAddress = it },
                    label = { Text("Campus Address") },
                    minLines = 2,
                    maxLines = 3,
                    modifier = Modifier.fillMaxWidth(),
                )
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "Contact Phone Numbers",
                            style = MaterialTheme.typography.labelLarge,
                            color = SarthiColors.Navy,
                        )
                        OutlinedButton(
                            onClick = {
                                if (schoolPhones.size < 10) {
                                    schoolPhones = schoolPhones + ""
                                }
                            },
                            enabled = schoolPhones.size < 10,
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            modifier = Modifier.heightIn(min = 48.dp).testTag("add_school_phone_button"),
                        ) {
                            Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Add Phone", maxLines = 1)
                        }
                    }
                    schoolPhones.forEachIndexed { idx, phoneValue ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            OutlinedTextField(
                                value = phoneValue,
                                onValueChange = { updated ->
                                    schoolPhones = schoolPhones.toMutableList().also { list -> list[idx] = updated }
                                },
                                label = { Text(if (idx == 0) "Primary Phone" else "Phone #${idx + 1}") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Next),
                                modifier = Modifier.weight(1f),
                            )
                            if (schoolPhones.size > 1) {
                                IconButton(
                                    onClick = {
                                        schoolPhones = schoolPhones.filterIndexed { i, _ -> i != idx }.ifEmpty { listOf("") }
                                    },
                                ) {
                                    Icon(
                                        imageVector = Icons.Outlined.Delete,
                                        contentDescription = "Remove phone number ${idx + 1}",
                                        tint = SarthiColors.DangerText,
                                    )
                                }
                            }
                        }
                    }
                }
                OutlinedTextField(
                    value = schoolEmail,
                    onValueChange = { schoolEmail = it },
                    label = { Text("Contact Email") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    modifier = Modifier.fillMaxWidth(),
                )
                HorizontalDivider(color = SarthiColors.Border)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Show Topper Banner on Website & App", style = MaterialTheme.typography.bodySmall, color = SarthiColors.Ink)
                    Switch(checked = showTopperBanner, onCheckedChange = { showTopperBanner = it })
                }
                SarthiDropdown(
                    label = "Featured Overall Topper",
                    selectedValue = featuredTopperId,
                    options = topperOptions,
                    onSelect = { featuredTopperId = it },
                )
            }
        }

        // ERP & Storage Settings
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Attendance, IDs & Storage", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                OutlinedTextField(value = cutoffTime, onValueChange = { cutoffTime = it }, label = { Text("Late Attendance Cutoff (HH:mm)") }, singleLine = true, modifier = Modifier.fillMaxWidth())

                HorizontalDivider(color = SarthiColors.Border)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Have Coaching Also?", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                        Text(
                            "Enables separate School vs Coaching enrollment & ID sequence",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                    }
                    Switch(checked = hasCoaching, onCheckedChange = { hasCoaching = it })
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Use Sections (A, B, C...)", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                        Text(
                            "Turn OFF to hide sections everywhere across this school (classes only)",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                    }
                    Switch(checked = sectionsEnabled, onCheckedChange = { sectionsEnabled = it })
                }

                val previewSchoolId = remember(prefix, nextSeq, padding, suffix) {
                    val seq = (nextSeq.toIntOrNull() ?: 1).coerceAtLeast(1)
                    val pad = (padding.toIntOrNull() ?: 3).coerceIn(0, 8)
                    val numStr = if (pad > 0) seq.toString().padStart(pad, '0') else seq.toString()
                    "$prefix$numStr$suffix"
                }
                Text(
                    if (hasCoaching) "School Student ID Sequence · Next: $previewSchoolId" else "Student ID Sequence · Next: $previewSchoolId",
                    style = MaterialTheme.typography.labelMedium,
                    color = SarthiColors.Navy,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = prefix, onValueChange = { prefix = it }, label = { Text("Prefix") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(
                        value = nextSeq,
                        onValueChange = { nextSeq = it.filter { ch -> ch.isDigit() } },
                        label = { Text("Next #") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.weight(0.7f),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = padding,
                        onValueChange = { padding = it.filter { ch -> ch.isDigit() } },
                        label = { Text("Padding") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.weight(0.7f),
                    )
                    OutlinedTextField(value = suffix, onValueChange = { suffix = it }, label = { Text("Suffix") }, singleLine = true, modifier = Modifier.weight(1f))
                }

                if (hasCoaching) {
                    val previewCoachingId = remember(coachingPrefix, coachingNextSeq, coachingPadding, coachingSuffix) {
                        val seq = (coachingNextSeq.toIntOrNull() ?: 1).coerceAtLeast(1)
                        val pad = (coachingPadding.toIntOrNull() ?: 3).coerceIn(0, 8)
                        val numStr = if (pad > 0) seq.toString().padStart(pad, '0') else seq.toString()
                        "$coachingPrefix$numStr$coachingSuffix"
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                    Text(
                        "Coaching Student ID Sequence · Next: $previewCoachingId",
                        style = MaterialTheme.typography.labelMedium,
                        color = SarthiColors.CoachingText,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(value = coachingPrefix, onValueChange = { coachingPrefix = it }, label = { Text("Coaching Prefix") }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(
                            value = coachingNextSeq,
                            onValueChange = { coachingNextSeq = it.filter { ch -> ch.isDigit() } },
                            label = { Text("Start #") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.weight(0.7f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = coachingPadding,
                            onValueChange = { coachingPadding = it.filter { ch -> ch.isDigit() } },
                            label = { Text("Padding") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.weight(0.7f),
                        )
                        OutlinedTextField(value = coachingSuffix, onValueChange = { coachingSuffix = it }, label = { Text("Suffix") }, singleLine = true, modifier = Modifier.weight(1f))
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    OutlinedTextField(
                        value = schoolIdText,
                        onValueChange = { if (tenantIdUnlocked) schoolIdText = it },
                        readOnly = !tenantIdUnlocked,
                        enabled = tenantIdUnlocked,
                        label = { Text("Tenant School ID") },
                        singleLine = true,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedButton(
                        onClick = { tenantIdUnlocked = !tenantIdUnlocked },
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) {
                        Icon(
                            imageVector = if (tenantIdUnlocked) Icons.Outlined.LockOpen else Icons.Outlined.Lock,
                            contentDescription = if (tenantIdUnlocked) "Lock Tenant School ID" else "Unlock Tenant School ID",
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(if (tenantIdUnlocked) "Lock" else "Edit")
                    }
                }
                OutlinedTextField(value = bucket, onValueChange = { bucket = it }, label = { Text("Cloud Storage Bucket") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        onSaveSettings(
                            settings.copy(
                                schoolId = schoolIdText.trim().ifBlank { settings.schoolId },
                                schoolName = schoolName.trim(),
                                academicSession = academicSession.trim(),
                                heroBadgeText = heroBadgeText.trim(),
                                schoolTagline = schoolTagline.trim(),
                                schoolAddress = schoolAddress.trim(),
                                schoolPhone = schoolPhones.map { it.trim() }.firstOrNull { it.isNotBlank() }.orEmpty(),
                                schoolPhones = schoolPhones.map { it.trim() }.filter { it.isNotBlank() }.distinct(),
                                schoolEmail = schoolEmail.trim(),
                                schoolLogoUrl = schoolLogoUrl.trim().ifBlank { null },
                                libraryCountDisplay = libraryCountDisplay.trim(),
                                showTopperBanner = showTopperBanner,
                                featuredTopperStudentId = featuredTopperId,
                                cutoffTime = cutoffTime.trim(),
                                studentIdPrefix = prefix.trim(),
                                studentIdNextSeq = (nextSeq.toIntOrNull() ?: 1).coerceAtLeast(1),
                                studentIdPadding = (padding.toIntOrNull() ?: 3).coerceIn(0, 8),
                                studentIdSuffix = suffix.trim(),
                                hasCoaching = hasCoaching,
                                sectionsEnabled = sectionsEnabled,
                                coachingIdPrefix = coachingPrefix.trim().ifBlank { "SC-2026-" },
                                coachingIdNextSeq = (coachingNextSeq.toIntOrNull() ?: 1).coerceAtLeast(1),
                                coachingIdPadding = (coachingPadding.toIntOrNull() ?: 3).coerceIn(0, 8),
                                coachingIdSuffix = coachingSuffix.trim(),
                                r2BucketName = bucket.trim(),
                            )
                        ) {}
                    },
                    enabled = !isSaving && schoolName.isNotBlank(),
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) {
                    if (isSaving) {
                        CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Saving...", fontWeight = FontWeight.SemiBold)
                    } else {
                        Text("Save School Branding & Settings", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        // Environment & AWS Production Scope Card (Owner Diagnostics)
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Owner Diagnostics & Environment", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    EnvironmentBadge(isProduction = state.envConfig.isProduction)
                }
                Text("Active: ${state.providerLabel}", style = MaterialTheme.typography.labelLarge, color = SarthiColors.GoldDark)
                Text(
                    text = "Provider: ${state.envConfig.backendProvider.wireValue} · Route mode: ${
                        if (state.envConfig.usesSharedApiRoutes) "shared /api/* routes" else "legacy /api/aws/* stub"
                    } · Region: ${state.envConfig.awsRegion}.",
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.InkMuted,
                )
                Spacer(modifier = Modifier.height(6.dp))
                OutlinedButton(onClick = onPingHealth, modifier = Modifier.heightIn(min = 48.dp)) {
                    Icon(Icons.Outlined.CloudSync, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Check Server Health (/api/health)")
                }
                state.healthStatus?.let { h ->
                    Text(
                        text = if (h.ok) "OK · env=${h.appEnv} · backend=${h.backendProvider} · storage=${h.storageProvider}"
                        else "Error: ${h.error}",
                        style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                        color = if (h.ok) SarthiColors.SuccessText else SarthiColors.DangerText,
                    )
                }
            }
        }
    }
}
