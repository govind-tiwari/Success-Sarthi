package com.successsarthi.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.PhoneAndroid
import androidx.compose.material.icons.outlined.Router
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.model.CardReaderDevice
import com.successsarthi.app.data.model.StaffRecord
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.nfc.protocol.ApduProtocol
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.SarthiConfirmBottomSheet
import com.successsarthi.app.ui.components.SarthiDropdown
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors

private data class AttendanceClassOption(
    val key: String,
    val label: String,
    val students: List<StudentRecord>,
)

private fun attendanceClassOptions(
    students: List<StudentRecord>,
    sectionsEnabled: Boolean,
): List<AttendanceClassOption> = students
    .groupBy { student ->
        val section = if (sectionsEnabled) student.section.trim() else ""
        "${student.className.trim().lowercase()}::${section.lowercase()}"
    }
    .map { (key, classStudents) ->
        val first = classStudents.first()
        AttendanceClassOption(
            key = key,
            label = formatClassLabel(first.className, first.section, sectionsEnabled)
                .ifBlank { "Unassigned class" },
            students = classStudents.sortedBy { it.name.lowercase() },
        )
    }
    .sortedWith(compareBy(String.CASE_INSENSITIVE_ORDER) { it.label })

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun QuickTapLinkedCardsSection(
    students: List<StudentRecord>,
    staff: List<StaffRecord>,
    sectionsEnabled: Boolean,
    isProcessingTap: Boolean,
    onQuickTap: (String) -> Unit,
) {
    val classOptions = remember(students, sectionsEnabled) {
        attendanceClassOptions(students, sectionsEnabled)
    }
    var selectedClassKey by remember { mutableStateOf("") }
    LaunchedEffect(classOptions) {
        if (classOptions.none { it.key == selectedClassKey }) {
            selectedClassKey = classOptions.firstOrNull()?.key.orEmpty()
        }
    }
    val selectedClass = classOptions.firstOrNull { it.key == selectedClassKey }
    val linkedStaff = remember(staff) {
        staff.filter { !it.cardUid.isNullOrBlank() || it.cardCode.isNotBlank() }
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            text = "Quick Tap Link Cards",
            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
            color = SarthiColors.Navy,
        )
        Text(
            text = "Select a class, then tap a student card. Attendance Done appears only after success.",
            style = MaterialTheme.typography.bodySmall,
            color = SarthiColors.InkSubtle,
        )
        if (classOptions.isNotEmpty()) {
            SarthiDropdown(
                label = "Class",
                selectedValue = selectedClassKey,
                options = classOptions.map { it.key to "${it.label} (${it.students.size})" },
                onSelect = { selectedClassKey = it },
            )
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            selectedClass?.students.orEmpty().forEach { stu ->
                val token = stu.cardUid?.takeIf { it.isNotBlank() }
                    ?.let { ApduProtocol.normalizeNfcIdentifier(it).ifBlank { it } }
                    ?: stu.cardCode.trim()
                OutlinedButton(
                    onClick = { onQuickTap(token) },
                    enabled = !isProcessingTap && token.isNotBlank(),
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Column {
                        Text(
                            text = stu.name,
                            style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                            color = SarthiColors.Ink,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = token.ifBlank { "No linked card" },
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                            color = SarthiColors.InkSubtle,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            if (selectedClass == null || selectedClass.students.isEmpty()) {
                Text(
                    text = "No students in this class yet.",
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.InkSubtle,
                )
            }
            linkedStaff.forEach { member ->
                val token = member.cardUid?.takeIf { it.isNotBlank() }
                    ?.let { ApduProtocol.normalizeNfcIdentifier(it).ifBlank { it } }
                    ?: member.cardCode.trim()
                OutlinedButton(
                    onClick = { onQuickTap(token) },
                    enabled = !isProcessingTap && token.isNotBlank(),
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Column {
                        Text(
                            text = "${member.name} (Teacher)",
                            style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                            color = SarthiColors.Ink,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = token,
                            style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                            color = SarthiColors.InkSubtle,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            OutlinedButton(
                onClick = { onQuickTap("UNKNOWN-9999") },
                enabled = !isProcessingTap,
                border = BorderStroke(1.dp, SarthiColors.DangerText.copy(alpha = 0.45f)),
                colors = ButtonDefaults.outlinedButtonColors(
                    containerColor = SarthiColors.DangerBg,
                    contentColor = SarthiColors.DangerText,
                ),
                modifier = Modifier.heightIn(min = 48.dp).testTag("test_unknown_card_button"),
            ) {
                Text(
                    text = "Test Unknown Card",
                    style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                )
            }
        }
    }
}

@Composable
internal fun OfflineQueueBanner(
    pendingCount: Int,
    isSyncing: Boolean,
    onSyncNow: () -> Unit,
) {
    if (pendingCount <= 0) return
    Surface(
        color = SarthiColors.WarningBg,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.WarningText.copy(alpha = 0.35f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f).padding(end = 8.dp),
            ) {
                Icon(
                    imageVector = Icons.Outlined.WifiOff,
                    contentDescription = null,
                    tint = SarthiColors.WarningText,
                    modifier = Modifier.size(18.dp),
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "$pendingCount tap event(s) buffered offline.",
                    style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                    color = SarthiColors.WarningText,
                )
            }
            Button(
                onClick = onSyncNow,
                enabled = !isSyncing,
                colors = ButtonDefaults.buttonColors(
                    containerColor = SarthiColors.WarningText,
                    contentColor = Color.White,
                ),
                modifier = Modifier.heightIn(min = 48.dp).testTag("attendance_sync_offline_button"),
            ) {
                if (isSyncing) {
                    CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Syncing...")
                } else {
                    Icon(Icons.Outlined.Sync, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Sync Now")
                }
            }
        }
    }
}

@Composable
internal fun ManualAttendanceCorrectionCard(
    students: List<StudentRecord>,
    sectionsEnabled: Boolean,
    isSaving: Boolean,
    onSubmitCorrection: (StudentRecord, String, (Boolean) -> Unit) -> Unit,
) {
    if (students.isEmpty()) return
    val classOptions = remember(students, sectionsEnabled) {
        attendanceClassOptions(students, sectionsEnabled)
    }
    var selectedClassKey by remember { mutableStateOf("") }
    var selectedStudentId by remember { mutableStateOf("") }
    var reason by remember { mutableStateOf("") }
    LaunchedEffect(classOptions) {
        if (classOptions.none { it.key == selectedClassKey }) {
            selectedClassKey = classOptions.firstOrNull()?.key.orEmpty()
        }
    }
    val classStudents = classOptions.firstOrNull { it.key == selectedClassKey }?.students.orEmpty()
    LaunchedEffect(classStudents) {
        if (classStudents.none { it.id == selectedStudentId }) {
            selectedStudentId = classStudents.firstOrNull()?.id.orEmpty()
        }
    }
    val selectedStudent = classStudents.firstOrNull { it.id == selectedStudentId }
    val studentOptions = remember(classStudents) {
        classStudents.map { student -> student.id to "${student.name} (${student.loginId})" }
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        HorizontalDivider(color = SarthiColors.Border)
        Text(
            text = "MANUAL ATTENDANCE CORRECTION",
            style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold),
            color = SarthiColors.Navy,
        )
        SarthiDropdown(
            label = "Class",
            selectedValue = selectedClassKey,
            options = classOptions.map { it.key to "${it.label} (${it.students.size})" },
            onSelect = { selectedClassKey = it },
        )
        if (classStudents.isEmpty()) {
            Text(
                text = "No students in this class yet. Select another class.",
                style = MaterialTheme.typography.bodySmall,
                color = SarthiColors.InkSubtle,
            )
        } else {
            SarthiDropdown(
                label = "Select Student",
                selectedValue = selectedStudent?.id.orEmpty(),
                options = studentOptions,
                onSelect = { selectedStudentId = it },
            )
        }
        OutlinedTextField(
            value = reason,
            onValueChange = { reason = it },
            label = { Text("Reason (required for audit log)") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Sentences,
                imeAction = ImeAction.Done,
            ),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedButton(
            onClick = {
                selectedStudent?.let { student ->
                    onSubmitCorrection(student, reason) { ok ->
                        if (ok) reason = ""
                    }
                }
            },
            enabled = !isSaving && selectedStudent != null && reason.trim().length >= 5,
            border = BorderStroke(1.dp, SarthiColors.Navy),
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("record_manual_correction_button"),
        ) {
            if (isSaving) {
                CircularProgressIndicator(strokeWidth = 2.dp, color = SarthiColors.Navy, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("Saving...", color = SarthiColors.Navy)
            } else {
                Text("Record Correction", color = SarthiColors.Navy, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
internal fun ApprovedReadersCard(
    readers: List<CardReaderDevice>,
    selectedReaderId: String,
    canManageReaders: Boolean,
    isSaving: Boolean,
    busyKeys: Set<String>,
    onSelectReader: (String) -> Unit,
    onUseThisPhone: (customName: String?, gate: String) -> Unit,
    onSaveReader: (CardReaderDevice, selectAfterSave: Boolean, onResult: (Boolean) -> Unit) -> Unit,
    onToggleApproval: (CardReaderDevice) -> Unit,
    onDeleteReader: (String) -> Unit,
) {
    val focusManager = LocalFocusManager.current
    var editingReaderId by remember { mutableStateOf<String?>(null) }
    var name by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var gate by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf("android-phone") }
    var pendingDelete by remember { mutableStateOf<CardReaderDevice?>(null) }

    fun resetForm() {
        editingReaderId = null
        name = ""
        code = ""
        gate = ""
        kind = "android-phone"
    }

    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Approved Readers & Phones (${readers.size})",
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                    modifier = Modifier.weight(1f),
                )
            }

            if (canManageReaders) {
                Button(
                    onClick = { onUseThisPhone(name.takeIf { it.isNotBlank() }, gate.ifBlank { "Main Gate" }) },
                    enabled = !isSaving,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = SarthiColors.Navy,
                        contentColor = Color.White,
                    ),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("use_phone_as_reader_button"),
                ) {
                    if (isSaving) {
                        CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Registering Phone...")
                    } else {
                        Icon(Icons.Outlined.PhoneAndroid, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Use This Phone as Reader", fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            if (readers.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Outlined.Router,
                    title = "No Readers Registered",
                    message = if (canManageReaders) {
                        "Tap \"Use This Phone as Reader\" above or add a USB/NFC reader below to start marking attendance."
                    } else {
                        "Ask your School Admin to register and approve this phone or an NFC reader."
                    },
                )
            } else {
                readers.forEach { reader ->
                    val isSelected = reader.id == selectedReaderId
                    val isRowBusy = "reader_del_${reader.id}" in busyKeys
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Icon(
                                        imageVector = if (reader.kind == "android-phone") Icons.Outlined.PhoneAndroid else Icons.Outlined.Router,
                                        contentDescription = null,
                                        tint = if (isSelected) SarthiColors.GoldDark else SarthiColors.Navy,
                                        modifier = Modifier.size(16.dp),
                                    )
                                    Text(
                                        text = reader.name,
                                        style = MaterialTheme.typography.labelLarge,
                                        color = SarthiColors.Ink,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                Text(
                                    text = "${reader.deviceCode} · ${reader.gate.ifBlank { "Main Gate" }} · ${reader.kind}",
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                )
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Surface(
                                    onClick = { if (canManageReaders && !isRowBusy) onToggleApproval(reader) },
                                    color = if (reader.approved) SarthiColors.SuccessBg else SarthiColors.DangerBg,
                                    shape = MaterialTheme.shapes.small,
                                    border = BorderStroke(
                                        1.dp,
                                        if (reader.approved) SarthiColors.SuccessText.copy(alpha = 0.35f)
                                        else SarthiColors.DangerText.copy(alpha = 0.35f),
                                    ),
                                    modifier = Modifier.heightIn(min = 48.dp),
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Text(
                                            text = if (reader.approved) "Approved" else "Blocked",
                                            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                                            color = if (reader.approved) SarthiColors.SuccessText else SarthiColors.DangerText,
                                        )
                                    }
                                }
                                if (canManageReaders) {
                                    IconButton(
                                        onClick = {
                                            editingReaderId = reader.id
                                            name = reader.name
                                            code = reader.deviceCode
                                            gate = reader.gate
                                            kind = reader.kind
                                        },
                                    ) {
                                        Icon(
                                            Icons.Outlined.Edit,
                                            contentDescription = "Edit ${reader.name}",
                                            tint = SarthiColors.Navy,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                    IconButton(
                                        onClick = { pendingDelete = reader },
                                        enabled = !isRowBusy,
                                    ) {
                                        Icon(
                                            Icons.Outlined.DeleteOutline,
                                            contentDescription = "Delete ${reader.name}",
                                            tint = SarthiColors.DangerText,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                }
                            }
                        }
                        if (!isSelected) {
                            TextButton(
                                onClick = { onSelectReader(reader.id) },
                                modifier = Modifier.heightIn(min = 48.dp),
                            ) {
                                Text("Set Active Reader", style = MaterialTheme.typography.labelSmall, color = SarthiColors.Navy)
                            }
                        } else {
                            StatusPill(
                                text = "ACTIVE",
                                containerColor = SarthiColors.GoldSoft,
                                contentColor = SarthiColors.GoldDark,
                            )
                        }
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            }

            if (canManageReaders) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = if (editingReaderId != null) "Edit Reader" else "Register New Reader / Phone",
                            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold),
                            color = SarthiColors.Navy,
                        )
                        if (editingReaderId != null) {
                            TextButton(onClick = { resetForm() }, modifier = Modifier.heightIn(min = 48.dp)) {
                                Text("Cancel")
                            }
                        }
                    }
                    OutlinedTextField(
                        value = name,
                        onValueChange = { name = it },
                        label = { Text("Reader name") },
                        singleLine = true,
                        enabled = !isSaving,
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Words,
                            imeAction = ImeAction.Next,
                        ),
                        keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(
                            value = code,
                            onValueChange = { code = it },
                            label = { Text("Device code") },
                            singleLine = true,
                            enabled = !isSaving,
                            textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Right) }),
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedTextField(
                            value = gate,
                            onValueChange = { gate = it },
                            label = { Text("Gate location") },
                            singleLine = true,
                            enabled = !isSaving,
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.Words,
                                imeAction = ImeAction.Done,
                            ),
                            keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = kind == "android-phone",
                            onClick = { kind = "android-phone" },
                            label = { Text("Android Phone Scanner") },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = SarthiColors.Navy,
                                selectedLabelColor = Color.White,
                            ),
                            modifier = Modifier.heightIn(min = 48.dp),
                        )
                        FilterChip(
                            selected = kind == "nfc-reader",
                            onClick = { kind = "nfc-reader" },
                            label = { Text("NFC Hardware Reader") },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = SarthiColors.Navy,
                                selectedLabelColor = Color.White,
                            ),
                            modifier = Modifier.heightIn(min = 48.dp),
                        )
                    }
                    Button(
                        onClick = {
                            val cleanName = name.trim()
                            val cleanCode = code.trim().uppercase()
                            if (cleanName.isBlank() || cleanCode.isBlank()) return@Button
                            val existing = readers.firstOrNull { it.id == editingReaderId }
                            val payload = if (existing != null) {
                                existing.copy(
                                    name = cleanName,
                                    deviceCode = cleanCode,
                                    gate = gate.trim().ifBlank { "Main Gate" },
                                    kind = kind,
                                )
                            } else {
                                CardReaderDevice(
                                    id = com.successsarthi.app.data.model.newRecordId("rdr"),
                                    name = cleanName,
                                    deviceCode = cleanCode,
                                    gate = gate.trim().ifBlank { "Main Gate" },
                                    kind = kind,
                                    approved = true,
                                    lastSeen = "Just added",
                                )
                            }
                            onSaveReader(payload, existing == null) { ok ->
                                if (ok) resetForm()
                            }
                        },
                        enabled = !isSaving && name.trim().isNotBlank() && code.trim().isNotBlank(),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = SarthiColors.Navy,
                            contentColor = Color.White,
                        ),
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("save_reader_button"),
                    ) {
                        if (isSaving) {
                            CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("Saving...")
                        } else {
                            Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(if (editingReaderId != null) "Save Reader" else "Add Reader", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }

    pendingDelete?.let { target ->
        SarthiConfirmBottomSheet(
            title = "Remove Reader?",
            message = "Remove \"${target.name}\" (${target.deviceCode}) from approved readers? Devices using this code will be blocked until re-added.",
            confirmLabel = "Remove",
            isDestructive = true,
            onConfirm = {
                pendingDelete = null
                onDeleteReader(target.id)
            },
            onDismiss = { pendingDelete = null },
        )
    }
}
