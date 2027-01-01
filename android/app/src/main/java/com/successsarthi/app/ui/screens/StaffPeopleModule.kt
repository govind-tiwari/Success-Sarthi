package com.successsarthi.app.ui.screens

import android.content.Intent
import android.net.Uri

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.AssignmentInd
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material.icons.outlined.School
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
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.model.AdmissionRecord
import com.successsarthi.app.data.model.LeaveRequest
import com.successsarthi.app.data.model.newRecordId
import kotlinx.coroutines.launch
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.SchoolClass
import com.successsarthi.app.data.model.SchoolSettings
import com.successsarthi.app.data.model.StaffRecord
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.data.model.areSectionsEnabled
import com.successsarthi.app.data.model.currentMonthIso
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.data.model.formatPaiseInr
import com.successsarthi.app.data.model.isValidEmailAddress
import com.successsarthi.app.data.model.isValidGuardianPhone
import com.successsarthi.app.data.model.normalizeGuardianPhones
import com.successsarthi.app.data.model.rupeesTextToPaise
import com.successsarthi.app.data.model.splitClassTag
import com.successsarthi.app.data.model.todayIsoDateLocal
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.protocol.ApduProtocol
import com.successsarthi.app.nfc.reader.NfcHardwareStatus
import com.successsarthi.app.nfc.reader.NfcReaderManager
import com.successsarthi.app.ui.components.DEFAULT_SECTIONS
import com.successsarthi.app.ui.components.DEFAULT_SUBJECTS
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.GlidingSegmentedTabs
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.SarthiConfirmBottomSheet
import com.successsarthi.app.ui.components.SarthiDateField
import com.successsarthi.app.ui.components.SarthiDropdown
import com.successsarthi.app.ui.components.SarthiNumericField
import com.successsarthi.app.ui.components.numericTextOrEmpty
import com.successsarthi.app.ui.components.parseOptionalDouble
import com.successsarthi.app.ui.components.parseOptionalInt
import com.successsarthi.app.ui.components.SarthiFilterBottomSheet
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.ThumbZoneSearchBar
import com.successsarthi.app.ui.components.UnifiedFileUploaderBar
import com.successsarthi.app.ui.components.cardOriginTransition
import com.successsarthi.app.ui.components.rememberSarthiHaptics
import com.successsarthi.app.ui.components.rememberSarthiViewModel
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.util.Locale

@Composable
fun PeopleAndAdmissionsModule(
    snapshot: ErpSnapshot,
    busyKeys: Set<String> = emptySet(),
    canWriteStudents: Boolean,
    canWriteClasses: Boolean,
    canWriteStaff: Boolean,
    canResetPasswords: Boolean,
    lastScannedNfcCode: String?,
    readerManager: NfcReaderManager?,
    onRegistrationScanChanged: (((CardReadResult) -> Unit)?) -> Unit = {},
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
    onSaveSettings: (SchoolSettings, onResult: (Boolean) -> Unit) -> Unit = { _, cb -> cb(true) },
) {
    var subTab by remember { mutableIntStateOf(0) }
    val tabs = listOf("Students (${snapshot.students.size})", "Admissions (${snapshot.admissions.size})", "Classes (${snapshot.classes.size})", "Staff (${snapshot.staff.size})")

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        GlidingSegmentedTabs(
            tabs = tabs,
            selectedIndex = subTab,
            onSelect = { subTab = it },
            scrollable = true,
        )

        AnimatedContent(
            targetState = subTab,
            transitionSpec = { cardOriginTransition() },
            label = "people_subtab_transition",
        ) { activeSub ->
        when (activeSub) {
            0 -> StudentsSubSection(
                snapshot = snapshot,
                busyKeys = busyKeys,
                canWriteStudents = canWriteStudents,
                canResetPasswords = canResetPasswords,
                lastScannedNfcCode = lastScannedNfcCode,
                readerManager = readerManager,
                onRegistrationScanChanged = onRegistrationScanChanged,
                onAddStudent = onAddStudent,
                onUpdateStudent = onUpdateStudent,
                onResetStudentPassword = onResetStudentPassword,
            )
            1 -> AdmissionsSubSection(
                snapshot = snapshot,
                busyKeys = busyKeys,
                canWriteStudents = canWriteStudents,
                onUpdateAdmissionStatus = onUpdateAdmissionStatus,
                onAddStudent = onAddStudent,
            )
            2 -> ClassesSubSection(
                snapshot = snapshot,
                isSaving = "class_save" in busyKeys,
                isSavingSettings = "settings_save" in busyKeys,
                canWriteClasses = canWriteClasses,
                onSaveClass = onSaveClass,
                onSaveSettings = onSaveSettings,
            )
            3 -> StaffSubSection(
                snapshot = snapshot,
                isSaving = "staff_save" in busyKeys,
                canWriteStaff = canWriteStaff,
                lastScannedNfcCode = lastScannedNfcCode,
                readerManager = readerManager,
                onRegistrationScanChanged = onRegistrationScanChanged,
                onSaveStaff = onSaveStaff,
            )
        }
        }
    }
}

@Composable
private fun NfcRegisterStrip(
    cardUid: String,
    cardCode: String,
    lastScannedNfcCode: String?,
    readerManager: NfcReaderManager?,
    duplicateOwner: String?,
    onRegistrationScanChanged: (((CardReadResult) -> Unit)?) -> Unit,
    onUidCaptured: (uid: String, code: String) -> Unit,
) {
    var scanning by remember { mutableStateOf(false) }
    var statusMsg by remember { mutableStateOf<String?>(null) }

    DisposableEffect(scanning, readerManager) {
        if (scanning) {
            if (readerManager == null) {
                statusMsg = "This device has no NFC hardware."
                scanning = false
            } else {
                val status = readerManager.getHardwareStatus()
                if (status != NfcHardwareStatus.AVAILABLE_ENABLED) {
                    statusMsg = if (status == NfcHardwareStatus.AVAILABLE_DISABLED) {
                        "Enable NFC in phone settings first."
                    } else {
                        "This device has no NFC hardware."
                    }
                    scanning = false
                } else {
                    statusMsg = "Hold the student's smart card against the back of this phone..."
                    onRegistrationScanChanged { result ->
                        val rawUid = result.rawUidHex?.ifBlank { result.credential } ?: result.credential
                        val uid = ApduProtocol.normalizeNfcIdentifier(rawUid)
                        val code = result.credential.trim().ifBlank { uid }
                        if (uid.isNotBlank()) {
                            onUidCaptured(uid, code)
                            statusMsg = "Card captured: $uid"
                            scanning = false
                        } else {
                            statusMsg = result.errorMessage ?: "Could not read card serial number."
                        }
                    }
                }
            }
        } else {
            onRegistrationScanChanged(null)
        }
        onDispose {
            onRegistrationScanChanged(null)
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(
                onClick = { scanning = !scanning },
                modifier = Modifier.weight(1f).heightIn(min = 48.dp),
            ) {
                Icon(Icons.Outlined.Nfc, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(if (scanning) "Stop Scanning" else "Tap Card to Link", maxLines = 1)
            }
            if (!lastScannedNfcCode.isNullOrBlank()) {
                TextButton(
                    onClick = {
                        val normLast = ApduProtocol.normalizeNfcIdentifier(lastScannedNfcCode)
                        onUidCaptured(normLast, cardCode.ifBlank { normLast })
                        statusMsg = "Applied last scanned code."
                    },
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Text("Use Last", maxLines = 1)
                }
            }
        }
        if (!statusMsg.isNullOrBlank()) {
            InlineNoticeBanner(
                message = statusMsg!!,
                isSuccess = statusMsg!!.startsWith("Card captured") || statusMsg!!.startsWith("Applied"),
                isError = statusMsg!!.startsWith("Could not") || statusMsg!!.startsWith("Enable") || statusMsg!!.startsWith("This device"),
            )
        }
        if (!duplicateOwner.isNullOrBlank()) {
            InlineNoticeBanner(
                message = "This card is already assigned to $duplicateOwner.",
                isError = true,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StudentsSubSection(
    snapshot: ErpSnapshot,
    busyKeys: Set<String>,
    canWriteStudents: Boolean,
    canResetPasswords: Boolean,
    lastScannedNfcCode: String?,
    readerManager: NfcReaderManager?,
    onRegistrationScanChanged: (((CardReadResult) -> Unit)?) -> Unit,
    onAddStudent: (String, String, String, String, String, String, String, String, String?, Boolean, String, String, String, String, String, (Boolean) -> Unit) -> Unit,
    onUpdateStudent: (StudentRecord, (Boolean) -> Unit) -> Unit,
    onResetStudentPassword: (StudentRecord) -> Unit,
) {
    val isSavingStudent = "student_save" in busyKeys
    val sectionsEnabled = snapshot.settings.areSectionsEnabled()
    val vm = rememberSarthiViewModel()
    val focusManager = LocalFocusManager.current
    var search by remember { mutableStateOf("") }
    var streamFilter by remember { mutableStateOf("all") }
    var showStreamFilterSheet by remember { mutableStateOf(false) }
    var formOpen by remember { mutableStateOf(false) }
    var editingStudent by remember { mutableStateOf<StudentRecord?>(null) }
    var pendingResetStudent by remember { mutableStateOf<StudentRecord?>(null) }
    var pendingDeleteStudent by remember { mutableStateOf<StudentRecord?>(null) }
    var certificateStudent by remember { mutableStateOf<StudentRecord?>(null) }
    var csvPreviewText by remember { mutableStateOf<String?>(null) }
    var csvFeedback by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    val context = androidx.compose.ui.platform.LocalContext.current
    val csvLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
            }.onSuccess { text ->
                if (text.isNullOrBlank()) {
                    csvFeedback = "Selected CSV file is empty." to true
                } else {
                    csvPreviewText = text
                }
            }.onFailure { error ->
                csvFeedback = (error.message ?: "Could not read CSV file.") to true
            }
        }
    }

    var name by remember { mutableStateOf("") }
    var className by remember { mutableStateOf("Grade 5") }
    var section by remember { mutableStateOf("A") }
    var guardian by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var extraPhones by remember { mutableStateOf<List<String>>(emptyList()) }
    var guardianEmail by remember { mutableStateOf("") }
    var admissionType by remember { mutableStateOf("new") }
    var joiningDate by remember { mutableStateOf(todayIsoDateLocal()) }
    var pendingFromMonth by remember { mutableStateOf("") }
    var monthlyFeeText by remember { mutableStateOf("") }
    var openingBalanceText by remember { mutableStateOf("") }
    var customStudentId by remember { mutableStateOf("") }
    var customRollNo by remember { mutableStateOf("") }
    var dateOfBirth by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var enrollmentType by remember { mutableStateOf("school") }
    var cardCode by remember { mutableStateOf("") }
    var cardUid by remember { mutableStateOf("") }
    var cardStatus by remember { mutableStateOf("active") }
    var photoUrl by remember { mutableStateOf<String?>(null) }
    var photoR2Key by remember { mutableStateOf<String?>(null) }
    var pendingDeletedPhotoKey by remember { mutableStateOf<String?>(null) }
    var parentalConsent by remember { mutableStateOf(false) }

    val classOptions = remember(snapshot.classes, snapshot.students) {
        val names = (snapshot.classes.map { it.name } + snapshot.students.map { it.className } + listOf("Nursery", "Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5", "Grade 6", "Grade 7", "Grade 8", "Grade 9", "Grade 10"))
            .filter { it.isNotBlank() }
            .distinct()
            .sorted()
        names.map { it to it }
    }
    val sectionOptions = remember(snapshot.classes, className) {
        val secs = (snapshot.classes.filter { it.name == className }.map { it.section } + DEFAULT_SECTIONS)
            .filter { it.isNotBlank() }
            .distinct()
            .sorted()
        secs.map { it to "Section $it" }
    }

    val duplicateOwner = remember(cardUid, snapshot.students, snapshot.staff, editingStudent) {
        val normalized = ApduProtocol.normalizeNfcIdentifier(cardUid)
        if (normalized.isBlank()) null
        else {
            snapshot.students.firstOrNull {
                it.id != editingStudent?.id && ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalized
            }?.let { "${it.name} (${it.loginId})" }
                ?: snapshot.staff.firstOrNull {
                    ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalized
                }?.let { "Staff: ${it.name}" }
        }
    }

    fun resetForm() {
        editingStudent = null
        name = ""
        className = snapshot.classes.firstOrNull()?.name ?: "Grade 5"
        section = if (sectionsEnabled) snapshot.classes.firstOrNull()?.section ?: "A" else ""
        guardian = ""
        phone = ""
        extraPhones = emptyList()
        guardianEmail = ""
        admissionType = "new"
        joiningDate = todayIsoDateLocal()
        pendingFromMonth = ""
        monthlyFeeText = ""
        openingBalanceText = ""
        customStudentId = ""
        customRollNo = ""
        dateOfBirth = ""
        address = ""
        enrollmentType = "school"
        cardCode = ""
        cardUid = ""
        cardStatus = "active"
        photoUrl = null
        photoR2Key = null
        pendingDeletedPhotoKey = null
        parentalConsent = false
    }

    val filteredStudents = remember(snapshot.students, search, streamFilter, snapshot.settings.hasCoaching) {
        snapshot.students.filter { stu ->
            val stream = if (stu.enrollmentType.equals("coaching", ignoreCase = true)) "coaching" else "school"
            val matchStream = snapshot.settings.hasCoaching != true || streamFilter == "all" || stream == streamFilter
            val matchSearch = search.isBlank() ||
                stu.name.contains(search, ignoreCase = true) ||
                stu.loginId.contains(search, ignoreCase = true) ||
                stu.rollNo.contains(search, ignoreCase = true) ||
                stu.className.contains(search, ignoreCase = true) ||
                stu.cardUid?.contains(search, ignoreCase = true) == true
            matchStream && matchSearch
        }
    }

    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "Student Directory (${filteredStudents.size})",
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (canWriteStudents) {
                    OutlinedButton(
                        onClick = {
                            if (formOpen) {
                                formOpen = false
                                resetForm()
                            } else {
                                resetForm()
                                formOpen = true
                            }
                        },
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) {
                        Icon(Icons.Outlined.PersonAdd, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(if (formOpen) "Close" else "Add Student", maxLines = 1, softWrap = false)
                    }
                }
            }
            if (canWriteStudents) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(
                        onClick = { csvLauncher.launch(arrayOf("text/csv", "text/plain", "text/comma-separated-values")) },
                        enabled = "student_csv_import" !in busyKeys,
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) {
                        Text(
                            if ("student_csv_import" in busyKeys) "Importing..." else "Import CSV",
                            maxLines = 1,
                            softWrap = false,
                        )
                    }
                    Text(
                        "Columns: Name, Class, Section, Guardian, Phone, CardCode, LoginId(optional)",
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.InkMuted,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                csvFeedback?.let { (message, isError) ->
                    InlineNoticeBanner(message = message, isSuccess = !isError, isError = isError)
                }
            }

            if (formOpen) {
                Surface(
                    color = SarthiColors.SurfaceSubtle,
                    shape = MaterialTheme.shapes.small,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(
                            text = if (editingStudent != null) "Edit Student · ${editingStudent!!.loginId}" else "Register New Student",
                            style = MaterialTheme.typography.labelLarge,
                            color = SarthiColors.Navy,
                        )

                        // 3:4 Passport Photo Uploader (Camera + Gallery + Crop + R2)
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, SarthiColors.Border),
                                color = SarthiColors.SurfaceWhite,
                                modifier = Modifier
                                    .width(60.dp)
                                    .aspectRatio(3f / 4f),
                            ) {
                                SmartSchoolImage(
                                    url = photoUrl,
                                    contentDescription = "Student passport photo preview",
                                    modifier = Modifier.fillMaxSize(),
                                ) {
                                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                        Icon(Icons.Outlined.Person, contentDescription = null, tint = SarthiColors.InkSubtle)
                                    }
                                }
                            }
                            UnifiedFileUploaderBar(
                                label = "Passport Photo (3:4)",
                                folder = "students",
                                enabled = canWriteStudents,
                                allowDocuments = false,
                                allowCrop = true,
                                defaultAspectRatio = 3f / 4f,
                                currentUrl = photoUrl,
                                currentName = photoR2Key?.substringAfterLast('/') ?: if (!photoUrl.isNullOrBlank()) "Passport Photo" else null,
                                onUploadBytes = { fileName, contentType, bytes, width, height, magicHex ->
                                    vm?.uploadMediaToR2("students", fileName, contentType, bytes, width, height, magicHex)
                                        ?: Result.failure(IllegalStateException("Upload service unavailable."))
                                },
                                onUploaded = { res ->
                                    photoUrl = res.url
                                    photoR2Key = res.key.takeIf { it.isNotBlank() }
                                },
                                onRemove = {
                                    photoR2Key?.takeIf { it.isNotBlank() }?.let { pendingDeletedPhotoKey = it }
                                    photoUrl = null
                                    photoR2Key = null
                                },
                                modifier = Modifier.weight(1f),
                            )
                        }

                        OutlinedTextField(
                            value = name,
                            onValueChange = { name = it },
                            label = { Text("Student Full Name") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.Words,
                                imeAction = ImeAction.Next,
                            ),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SarthiDropdown(
                                label = "Class",
                                selectedValue = className,
                                options = classOptions,
                                onSelect = { className = it },
                                modifier = Modifier.weight(1f),
                            )
                            if (sectionsEnabled) {
                                SarthiDropdown(
                                    label = "Section",
                                    selectedValue = section,
                                    options = sectionOptions,
                                    onSelect = { section = it },
                                    modifier = Modifier.weight(0.8f),
                                )
                            }
                        }
                        OutlinedTextField(
                            value = guardian,
                            onValueChange = { guardian = it },
                            label = { Text("Guardian Name") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.Words,
                                imeAction = ImeAction.Next,
                            ),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        val allPhoneDrafts = listOf(phone) + extraPhones
                        val hasInvalidPhone = allPhoneDrafts.any { it.isNotBlank() && !isValidGuardianPhone(it) }
                        val normalizedPreviewPhones = normalizeGuardianPhones(phone, extraPhones)
                        val hasDuplicatePhone = allPhoneDrafts.count { it.isNotBlank() } > normalizedPreviewPhones.size
                        val isEmailInvalid = !isValidEmailAddress(guardianEmail)
                        val parsedOpeningPaise = if (openingBalanceText.isBlank()) 0L else rupeesTextToPaise(openingBalanceText)
                        val isOpeningInvalid = openingBalanceText.isNotBlank() && parsedOpeningPaise == null
                        val parsedMonthlyPaise = if (monthlyFeeText.isBlank()) 0L else rupeesTextToPaise(monthlyFeeText)
                        val isMonthlyInvalid = monthlyFeeText.isNotBlank() && parsedMonthlyPaise == null

                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = "Guardian Phone Numbers (${normalizedPreviewPhones.size})",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = SarthiColors.Navy,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                TextButton(
                                    onClick = { extraPhones = extraPhones + "" },
                                    enabled = extraPhones.size < 4,
                                    modifier = Modifier.heightIn(min = 48.dp),
                                ) {
                                    Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text("Add Phone", maxLines = 1, softWrap = false)
                                }
                            }
                            OutlinedTextField(
                                value = phone,
                                onValueChange = { phone = it },
                                label = { Text("Primary Guardian Phone *") },
                                singleLine = true,
                                isError = phone.isNotBlank() && !isValidGuardianPhone(phone),
                                supportingText = if (phone.isNotBlank() && !isValidGuardianPhone(phone)) {
                                    { Text("Enter 7–15 digits.", color = SarthiColors.DangerText) }
                                } else null,
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Phone,
                                    imeAction = ImeAction.Next,
                                ),
                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            extraPhones.forEachIndexed { idx, extraVal ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    OutlinedTextField(
                                        value = extraVal,
                                        onValueChange = { updated ->
                                            extraPhones = extraPhones.toMutableList().also { list -> list[idx] = updated }
                                        },
                                        label = { Text("Additional Phone #${idx + 2}") },
                                        singleLine = true,
                                        isError = extraVal.isNotBlank() && !isValidGuardianPhone(extraVal),
                                        keyboardOptions = KeyboardOptions(
                                            keyboardType = KeyboardType.Phone,
                                            imeAction = ImeAction.Next,
                                        ),
                                        modifier = Modifier.weight(1f),
                                    )
                                    IconButton(
                                        onClick = {
                                            extraPhones = extraPhones.filterIndexed { i, _ -> i != idx }
                                        },
                                    ) {
                                        Icon(Icons.Outlined.Delete, contentDescription = "Remove phone", tint = SarthiColors.DangerText)
                                    }
                                }
                            }
                            if (hasDuplicatePhone) {
                                Text(
                                    text = "Duplicate numbers will be merged automatically on save.",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = SarthiColors.GoldDark,
                                )
                            }
                        }

                        OutlinedTextField(
                            value = guardianEmail,
                            onValueChange = { guardianEmail = it },
                            label = { Text("Guardian Email (optional)") },
                            singleLine = true,
                            isError = isEmailInvalid,
                            supportingText = if (isEmailInvalid) {
                                { Text("Enter a valid email address.", color = SarthiColors.DangerText) }
                            } else null,
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Email,
                                imeAction = ImeAction.Next,
                            ),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )

                        HorizontalDivider(color = SarthiColors.Border)
                        Text("Admission Type & Fee Profile", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            FilterChip(
                                selected = admissionType != "old",
                                onClick = {
                                    admissionType = "new"
                                    if (joiningDate.isBlank()) joiningDate = todayIsoDateLocal()
                                },
                                label = { Text("New Student") },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = SarthiColors.Navy,
                                    selectedLabelColor = Color.White,
                                ),
                            )
                            FilterChip(
                                selected = admissionType == "old",
                                onClick = {
                                    admissionType = "old"
                                    if (pendingFromMonth.isBlank()) pendingFromMonth = currentMonthIso()
                                },
                                label = { Text("Old Student") },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = SarthiColors.Navy,
                                    selectedLabelColor = Color.White,
                                ),
                            )
                        }
                        // Web parity: two columns from 34rem (544dp) container
                        // width, stacked full-width below it so neither the
                        // date picker nor the month field is squeezed.
                        BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
                            if (maxWidth >= 544.dp) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.Top,
                                ) {
                                    SarthiDateField(
                                        value = joiningDate,
                                        onValueChange = { joiningDate = it },
                                        label = "Joining Date",
                                        modifier = Modifier.weight(1f),
                                    )
                                    OutlinedTextField(
                                        value = pendingFromMonth,
                                        onValueChange = { pendingFromMonth = it.trim() },
                                        label = { Text("Pending From (YYYY-MM)", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                        placeholder = { Text("YYYY-MM") },
                                        singleLine = true,
                                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            } else {
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    SarthiDateField(
                                        value = joiningDate,
                                        onValueChange = { joiningDate = it },
                                        label = "Joining Date",
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                    OutlinedTextField(
                                        value = pendingFromMonth,
                                        onValueChange = { pendingFromMonth = it.trim() },
                                        label = { Text("Pending From (YYYY-MM)", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                                        placeholder = { Text("YYYY-MM") },
                                        singleLine = true,
                                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SarthiNumericField(
                                value = monthlyFeeText,
                                onValueChange = { monthlyFeeText = it },
                                label = "Monthly Fee (₹)",
                                decimal = true,
                                minValue = 0.0,
                                placeholder = "e.g. 2000",
                                errorText = if (isMonthlyInvalid) "Enter a valid amount" else null,
                                modifier = Modifier.weight(1f),
                            )
                            SarthiNumericField(
                                value = openingBalanceText,
                                onValueChange = { openingBalanceText = it },
                                label = "Lump-Sum / Opening (₹)",
                                decimal = true,
                                minValue = 0.0,
                                placeholder = "Blank = none",
                                errorText = if (isOpeningInvalid) "Enter a valid amount" else null,
                                modifier = Modifier.weight(1f),
                            )
                        }
                        Text(
                            text = if (admissionType == "old") {
                                "Old Student: track prior pending dues via Pending From Month and/or Lump-Sum Opening Balance."
                            } else {
                                "New Student (default): monthly fee starts from Joining Date; opening balance stays ₹0 unless specified."
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = SarthiColors.InkSubtle,
                        )
                        if (snapshot.settings.hasCoaching == true) {
                            SarthiDropdown(
                                label = "Enrollment Type",
                                selectedValue = enrollmentType,
                                options = listOf("school" to "School Student", "coaching" to "Coaching Student"),
                                onSelect = { enrollmentType = it },
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = customStudentId,
                                onValueChange = { customStudentId = it },
                                label = { Text(if (editingStudent != null) "Student ID" else "Custom ID (optional)") },
                                singleLine = true,
                                textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Right) }),
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedTextField(
                                value = customRollNo,
                                onValueChange = { customRollNo = it },
                                label = { Text("Roll No") },
                                singleLine = true,
                                textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Number,
                                    imeAction = ImeAction.Next,
                                ),
                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                                modifier = Modifier.weight(0.75f),
                            )
                        }
                        SarthiDateField(
                            value = dateOfBirth,
                            onValueChange = { dateOfBirth = it },
                            label = "Date of Birth",
                            maxDate = todayIsoDateLocal(),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = address,
                            onValueChange = { address = it },
                            label = { Text("Student Address") },
                            minLines = 2,
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.Sentences,
                                imeAction = ImeAction.Next,
                            ),
                            modifier = Modifier.fillMaxWidth(),
                        )

                        HorizontalDivider(color = SarthiColors.Border)
                        Text("Smart Card Linking", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                        NfcRegisterStrip(
                            cardUid = cardUid,
                            cardCode = cardCode,
                            lastScannedNfcCode = lastScannedNfcCode,
                            readerManager = readerManager,
                            duplicateOwner = duplicateOwner,
                            onRegistrationScanChanged = onRegistrationScanChanged,
                            onUidCaptured = { uid, code ->
                                cardUid = uid
                                if (cardCode.isBlank()) cardCode = code
                            },
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = cardCode,
                                onValueChange = { cardCode = it },
                                label = { Text("Card Code") },
                                singleLine = true,
                                textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Right) }),
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedTextField(
                                value = cardUid,
                                onValueChange = { cardUid = it.uppercase(Locale.US) },
                                label = { Text("Card Serial Number") },
                                singleLine = true,
                                textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                                modifier = Modifier.weight(1f),
                            )
                        }
                        SarthiDropdown(
                            label = "Card Status",
                            selectedValue = cardStatus,
                            options = listOf("active" to "Active", "unassigned" to "Unassigned", "revoked" to "Revoked / Blocked"),
                            onSelect = { cardStatus = it },
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .heightIn(min = 48.dp)
                                .toggleable(
                                    value = parentalConsent,
                                    role = Role.Checkbox,
                                    onValueChange = { parentalConsent = it },
                                ),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(checked = parentalConsent, onCheckedChange = null)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = "Parental consent to display name & photo on topper banner",
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkMuted,
                            )
                        }

                        Button(
                            onClick = {
                                val editing = editingStudent
                                val normUid = ApduProtocol.normalizeNfcIdentifier(cardUid)
                                val mergedPhones = normalizeGuardianPhones(phone, extraPhones)
                                val primaryPhone = mergedPhones.firstOrNull().orEmpty()
                                val openingPaise = rupeesTextToPaise(openingBalanceText) ?: 0L
                                val cleanedAdmissionType = if (admissionType == "old") "old" else "new"
                                val cleanedJoinDate = joiningDate.trim().ifBlank { todayIsoDateLocal() }
                                val cleanedPendingMonth = pendingFromMonth.trim().ifBlank { "" }
                                val cleanedEmail = guardianEmail.trim().ifBlank { null }
                                if (editing != null) {
                                    onUpdateStudent(
                                        editing.copy(
                                            loginId = customStudentId.trim().ifBlank { editing.loginId },
                                            name = name.trim(),
                                            className = className.trim(),
                                            section = if (sectionsEnabled) section.trim() else editing.section,
                                            rollNo = customRollNo.trim().ifBlank { editing.rollNo },
                                            enrollmentType = if (snapshot.settings.hasCoaching == true) enrollmentType else editing.enrollmentType,
                                            dateOfBirth = dateOfBirth.trim().ifBlank { null },
                                            address = address.trim().ifBlank { null },
                                            guardianName = guardian.trim(),
                                            guardianPhone = primaryPhone,
                                            guardianPhones = mergedPhones,
                                            guardianEmail = cleanedEmail,
                                            admissionType = cleanedAdmissionType,
                                            joiningDate = cleanedJoinDate.ifBlank { null },
                                            pendingFromMonth = cleanedPendingMonth.ifBlank { null },
                                            openingBalancePaise = openingPaise,
                                            cardCode = cardCode.trim(),
                                            cardUid = normUid.ifBlank { null },
                                            cardStatus = cardStatus,
                                            photoUrl = photoUrl,
                                            photoR2Key = photoR2Key,
                                            parentalConsent = parentalConsent,
                                        )
                                    ) { ok ->
                                        if (ok) {
                                            pendingDeletedPhotoKey?.let { vm?.deleteR2Object(it) }
                                            resetForm()
                                            formOpen = false
                                        }
                                    }
                                } else {
                                    if (vm != null) {
                                        vm.addStudentWithPhotoKey(
                                            name = name,
                                            className = className,
                                            section = if (sectionsEnabled) section else "",
                                            guardianName = guardian,
                                            guardianPhone = primaryPhone,
                                            cardCode = cardCode,
                                            cardUid = normUid,
                                            cardStatus = cardStatus,
                                            photoUrl = photoUrl,
                                            photoR2Key = photoR2Key,
                                            parentalConsent = parentalConsent,
                                            enrollmentType = enrollmentType,
                                            customStudentId = customStudentId,
                                            customRollNo = customRollNo,
                                            dateOfBirth = dateOfBirth,
                                            address = address,
                                            admissionType = cleanedAdmissionType,
                                            joiningDate = cleanedJoinDate,
                                            pendingFromMonth = cleanedPendingMonth,
                                            monthlyFeeRupees = monthlyFeeText,
                                            openingBalancePaise = openingPaise,
                                            guardianPhones = mergedPhones,
                                            guardianEmail = guardianEmail,
                                        ) { ok ->
                                            if (ok) {
                                                resetForm()
                                                formOpen = false
                                            }
                                        }
                                    } else {
                                        onAddStudent(
                                            name, className, if (sectionsEnabled) section else "", guardian, primaryPhone,
                                            cardCode, normUid, cardStatus, photoUrl, parentalConsent,
                                            enrollmentType, customStudentId, customRollNo, dateOfBirth, address
                                        ) { ok ->
                                            if (ok) {
                                                resetForm()
                                                formOpen = false
                                            }
                                        }
                                    }
                                }
                            },
                            enabled = !isSavingStudent && duplicateOwner == null && name.isNotBlank() && guardian.isNotBlank() &&
                                phone.isNotBlank() && !hasInvalidPhone && !isEmailInvalid && !isOpeningInvalid && !isMonthlyInvalid,
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) {
                            if (isSavingStudent) {
                                CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(if (editingStudent != null) "Saving..." else "Adding Student...")
                            } else {
                                Text(if (editingStudent != null) "Save Student Changes" else "Allocate ID & Save Student")
                            }
                        }
                    }
                }
            }

            if (filteredStudents.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Outlined.Person,
                    title = if (search.isBlank()) "No Students Enrolled" else "No Matching Students",
                    message = if (search.isBlank()) "Tap Add Student to enroll a student and link their smart card." else "Try a different name, ID, roll number, or class filter.",
                    actionLabel = when {
                        search.isNotBlank() || streamFilter != "all" -> "Clear Filters"
                        canWriteStudents -> "Add Student"
                        else -> null
                    },
                    onAction = when {
                        search.isNotBlank() || streamFilter != "all" -> {
                            { search = ""; streamFilter = "all" }
                        }
                        canWriteStudents -> {
                            {
                                editingStudent = null
                                formOpen = true
                            }
                        }
                        else -> null
                    },
                )
            } else {
                if (filteredStudents.size > 40) {
                    Text(
                        text = "Showing 40 of ${filteredStudents.size} students — use search below to filter",
                        style = MaterialTheme.typography.labelSmall,
                        color = SarthiColors.InkMuted,
                    )
                }
                filteredStudents.take(40).forEach { stu ->
                    val openEdit: () -> Unit = {
                        editingStudent = stu
                        name = stu.name
                        className = stu.className
                        section = stu.section
                        guardian = stu.guardianName
                        val existingPhones = normalizeGuardianPhones(stu.guardianPhone, stu.guardianPhones)
                        phone = existingPhones.firstOrNull() ?: stu.guardianPhone
                        extraPhones = if (existingPhones.size > 1) existingPhones.drop(1) else emptyList()
                        guardianEmail = stu.guardianEmail.orEmpty()
                        admissionType = if (stu.admissionType.equals("old", ignoreCase = true)) "old" else "new"
                        joiningDate = stu.joiningDate?.takeIf { it.isNotBlank() } ?: todayIsoDateLocal()
                        pendingFromMonth = stu.pendingFromMonth.orEmpty()
                        monthlyFeeText = ""
                        openingBalanceText = if (stu.openingBalancePaise > 0L) {
                            val rs = stu.openingBalancePaise / 100L
                            val ps = stu.openingBalancePaise % 100L
                            if (ps == 0L) rs.toString() else "$rs.${ps.toString().padStart(2, '0')}"
                        } else ""
                        customStudentId = stu.loginId
                        customRollNo = stu.rollNo
                        dateOfBirth = stu.dateOfBirth.orEmpty()
                        address = stu.address.orEmpty()
                        enrollmentType = if (stu.enrollmentType.equals("coaching", ignoreCase = true)) "coaching" else "school"
                        cardCode = stu.cardCode
                        cardUid = stu.cardUid.orEmpty()
                        cardStatus = stu.cardStatus ?: "active"
                        photoUrl = stu.photoUrl
                        photoR2Key = stu.photoR2Key
                        pendingDeletedPhotoKey = null
                        parentalConsent = stu.parentalConsent
                        formOpen = true
                    }
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .padding(vertical = 8.dp, horizontal = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Surface(
                                shape = RoundedCornerShape(6.dp),
                                border = BorderStroke(1.dp, SarthiColors.Border),
                                modifier = Modifier.width(40.dp).aspectRatio(3f / 4f),
                            ) {
                                SmartSchoolImage(url = stu.photoUrl, contentDescription = null, modifier = Modifier.fillMaxSize()) {
                                    Box(
                                        modifier = Modifier.fillMaxSize().background(SarthiColors.SurfaceSubtle),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Icon(Icons.Outlined.Person, contentDescription = null, tint = SarthiColors.InkSubtle, modifier = Modifier.size(18.dp))
                                    }
                                }
                            }
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        stu.name,
                                        style = MaterialTheme.typography.labelLarge,
                                        color = SarthiColors.Ink,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    if (stu.enrollmentType.equals("coaching", ignoreCase = true)) {
                                        StatusPill("Coaching", SarthiColors.CoachingBg, SarthiColors.CoachingText)
                                    }
                                    StatusPill(
                                        if (stu.admissionType.equals("old", ignoreCase = true)) "Old" else "New",
                                        if (stu.admissionType.equals("old", ignoreCase = true)) SarthiColors.WarningBg else SarthiColors.InfoBg,
                                        if (stu.admissionType.equals("old", ignoreCase = true)) SarthiColors.WarningText else SarthiColors.InfoText,
                                    )
                                }
                                Text(
                                    "${stu.loginId} · Roll #${stu.rollNo} · ${formatClassLabel(stu.className, stu.section, sectionsEnabled)}",
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                val phoneCount = normalizeGuardianPhones(stu.guardianPhone, stu.guardianPhones).size
                                val extraMeta = buildList {
                                    if (stu.openingBalancePaise > 0L) add("Opening ${formatPaiseInr(stu.openingBalancePaise)}")
                                    if (phoneCount > 1) add("$phoneCount phones")
                                    if (!stu.guardianEmail.isNullOrBlank()) add(stu.guardianEmail)
                                }
                                if (extraMeta.isNotEmpty()) {
                                    Text(
                                        extraMeta.joinToString(" · "),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = SarthiColors.InkMuted,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                                Text(
                                    stu.cardUid?.let { "Card: $it" } ?: stu.cardCode,
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        if (canWriteStudents || canResetPasswords) {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    OutlinedButton(
                                        onClick = { certificateStudent = stu },
                                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                    ) {
                                        Text("Certificate", maxLines = 1, softWrap = false)
                                    }
                                    if (canResetPasswords) {
                                        val isResetting = "reset_pw_${stu.id}" in busyKeys
                                        OutlinedButton(
                                            onClick = { pendingResetStudent = stu },
                                            enabled = !isResetting,
                                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                        ) {
                                            if (isResetting) {
                                                CircularProgressIndicator(strokeWidth = 2.dp, color = SarthiColors.Navy, modifier = Modifier.size(16.dp))
                                            } else {
                                                Text("Reset Password", maxLines = 1, softWrap = false)
                                            }
                                        }
                                    }
                                }
                                if (canWriteStudents) {
                                    val isDeletingStudent = "students_del_${stu.id}" in busyKeys
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        OutlinedButton(
                                            onClick = openEdit,
                                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                        ) {
                                            Icon(Icons.Outlined.Edit, contentDescription = null, tint = SarthiColors.Navy, modifier = Modifier.size(18.dp))
                                            Spacer(modifier = Modifier.width(6.dp))
                                            Text("Edit", maxLines = 1, softWrap = false)
                                        }
                                        OutlinedButton(
                                            onClick = { pendingDeleteStudent = stu },
                                            enabled = !isDeletingStudent,
                                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                        ) {
                                            Icon(Icons.Outlined.Delete, contentDescription = null, tint = SarthiColors.DangerText, modifier = Modifier.size(18.dp))
                                            Spacer(modifier = Modifier.width(6.dp))
                                            Text("Delete", maxLines = 1, softWrap = false)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }

            // Thumb-zone search & optional stream filter bottom sheet near the student rows.
            Spacer(modifier = Modifier.height(4.dp))
            ThumbZoneSearchBar(
                query = search,
                onQueryChange = { search = it },
                placeholder = "Search students",
                filterLabel = "Filter enrollment stream",
                activeFilterCount = if (streamFilter != "all") 1 else 0,
                onFilterClick = if (snapshot.settings.hasCoaching == true) {
                    { showStreamFilterSheet = true }
                } else null,
            )
        }
    }

    if (showStreamFilterSheet && snapshot.settings.hasCoaching == true) {
        SarthiFilterBottomSheet(
            title = "Filter by Stream",
            options = listOf(
                "all" to "All Students",
                "school" to "School Stream",
                "coaching" to "Coaching Stream",
            ),
            selectedValue = streamFilter,
            onSelect = { streamFilter = it },
            onDismiss = { showStreamFilterSheet = false },
        )
    }

    csvPreviewText?.let { csvText ->
        val previewLines = csvText.lines().map { it.trim() }.filter { it.isNotBlank() }
        AlertDialog(
            onDismissRequest = { csvPreviewText = null },
            title = { Text("Import Students from CSV?", color = SarthiColors.Navy) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        "${previewLines.size} line(s) found. Columns: Name, Class, Section, Guardian, Phone, CardCode, LoginId (optional), FeeDue (optional, blank = 0). Name, an existing Class and a valid guardian Phone are required; no fake phone is created. Duplicate LoginId or CardCode aborts the whole import before any ID is allocated. Fee-plan enrollment is not automatic after import.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = SarthiColors.InkMuted,
                    )
                    previewLines.take(5).forEach { line ->
                        Text(line, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle, maxLines = 1)
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        csvPreviewText = null
                        vm?.importStudentsCsv(csvText) { ok, message ->
                            csvFeedback = message to !ok
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                ) { Text("Import") }
            },
            dismissButton = {
                TextButton(onClick = { csvPreviewText = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }

    certificateStudent?.let { stu ->
        var docType by remember(stu.id) { mutableStateOf("id") }
        val schoolName = snapshot.settings.schoolName
        val classLabel = formatClassLabel(stu.className, stu.section, sectionsEnabled)
        val certificateText = when (docType) {
            "id" -> buildString {
                appendLine("$schoolName - Student Identity Card")
                appendLine("Name: ${stu.name}")
                appendLine("Student ID: ${stu.loginId} · Roll: ${stu.rollNo}")
                appendLine("Class: $classLabel")
                appendLine("Guardian: ${stu.guardianName} (${stu.guardianPhone})")
                appendLine("Card: ${stu.cardCode}")
            }
            "transfer" -> buildString {
                appendLine("$schoolName - Transfer Certificate (TC) - DRAFT ONLY, NOT A FORMAL TC")
                appendLine(
                    "This draft must not be issued to a parent or another school. Formal TC issuance " +
                        "still needs leaving date, reason for leaving, dues clearance, date of birth " +
                        "verification, a serial number and a persisted issuance/audit record, which " +
                        "are not captured yet. Sharing/printing is disabled for this draft."
                )
                appendLine("Student: ${stu.name} (Login ID: ${stu.loginId}), Class: $classLabel")
            }
            else -> buildString {
                val title = when (docType) {
                    "bonafide" -> "Bonafide Student Certificate"
                    else -> "Character & Conduct Certificate"
                }
                appendLine("$schoolName - $title")
                appendLine(
                    "This certifies that ${stu.name} (Login ID: ${stu.loginId}), ward of ${stu.guardianName}, " +
                        "is enrolled in $classLabel at $schoolName during the academic session " +
                        "${snapshot.settings.academicSession ?: "2026-27"}. Attendance stands at ${stu.attendancePct}%. " +
                        "Conduct observed by faculty is satisfactory."
                )
                appendLine("Issued: ${todayIsoDateLocal()}")
                appendLine("Principal Signature: ____________________")
            }
        }
        AlertDialog(
            onDismissRequest = { certificateStudent = null },
            title = { Text("ID Card & Certificate", color = SarthiColors.Navy) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(listOf("id" to "ID Card", "bonafide" to "Bonafide", "transfer" to "Transfer", "character" to "Character")) { (value, label) ->
                            FilterChip(
                                selected = docType == value,
                                onClick = { docType = value },
                                label = { Text(label) },
                            )
                        }
                    }
                    Text(certificateText, style = MaterialTheme.typography.bodyMedium, color = SarthiColors.Ink)
                }
            },
            confirmButton = {
                Button(
                    enabled = docType != "transfer",
                    onClick = {
                        val intent = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_SUBJECT, "Certificate - ${stu.name}")
                            putExtra(Intent.EXTRA_TEXT, certificateText)
                        }
                        context.startActivity(Intent.createChooser(intent, "Share / Print Certificate"))
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                ) { Text(if (docType == "transfer") "Share disabled (draft)" else "Share / Print") }
            },
            dismissButton = {
                TextButton(onClick = { certificateStudent = null }) {
                    Text("Close", color = SarthiColors.Navy)
                }
            },
        )
    }

    pendingResetStudent?.let { target ->
        SarthiConfirmBottomSheet(
            title = "Reset Student Password?",
            message = "Reset password for ${target.name} (${target.loginId}) back to the default temporary password? They will be asked to choose a new password on next sign-in.",
            confirmLabel = "Reset Password",
            isDestructive = true,
            onConfirm = {
                pendingResetStudent = null
                onResetStudentPassword(target)
            },
            onDismiss = { pendingResetStudent = null },
        )
    }

    pendingDeleteStudent?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDeleteStudent = null },
            title = { Text("Delete Student?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Permanently delete ${target.name} (${target.loginId})? This removes the student record from the directory and cannot be undone.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingDeleteStudent = null
                        vm?.deleteCollectionRecord("students", target.id, target.name)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.DangerText, contentColor = Color.White),
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteStudent = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }
}

@Composable
private fun AdmissionsSubSection(
    snapshot: ErpSnapshot,
    busyKeys: Set<String>,
    canWriteStudents: Boolean,
    onUpdateAdmissionStatus: (AdmissionRecord, String) -> Unit,
    onAddStudent: (String, String, String, String, String, String, String, String, String?, Boolean, String, String, String, String, String, (Boolean) -> Unit) -> Unit,
) {
    val vm = rememberSarthiViewModel()
    val sectionsEnabled = snapshot.settings.areSectionsEnabled()
    val isSavingStudent = "student_save" in busyKeys
    var pendingRejectAdmission by remember { mutableStateOf<AdmissionRecord?>(null) }
    var pendingDeleteAdmission by remember { mutableStateOf<AdmissionRecord?>(null) }
    var pendingConvertAdmission by remember { mutableStateOf<AdmissionRecord?>(null) }
    var convertSection by remember { mutableStateOf(if (sectionsEnabled) "A" else "") }
    var convertRollNo by remember { mutableStateOf("") }
    var convertEnrollmentType by remember { mutableStateOf("school") }
    var convertParentalConsent by remember { mutableStateOf(false) }
    var openingDocKey by remember { mutableStateOf<String?>(null) }
    var docError by remember { mutableStateOf<String?>(null) }
    val docContext = LocalContext.current
    val docScope = rememberCoroutineScope()

    val classSectionOptions = remember(snapshot.classes) {
        (snapshot.classes.map { it.section } + DEFAULT_SECTIONS)
            .filter { it.isNotBlank() }
            .distinct()
            .sorted()
            .map { it to "Section $it" }
    }

    Surface(
        color = SarthiColors.SurfaceWhite,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, SarthiColors.Border),
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Admission Enquiries (${snapshot.admissions.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
            docError?.let { err ->
                Text(err, style = MaterialTheme.typography.bodySmall, color = SarthiColors.DangerText)
            }
            if (snapshot.admissions.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Outlined.AssignmentInd,
                    title = "No Admission Enquiries",
                    message = "Submitted admission enquiries from families will appear here.",
                )
            } else {
                if (snapshot.admissions.size > 25) {
                    Text(
                        text = "Showing 25 of ${snapshot.admissions.size} enquiries",
                        style = MaterialTheme.typography.labelSmall,
                        color = SarthiColors.InkMuted,
                    )
                }
                snapshot.admissions.take(25).forEach { adm ->
                    val statusLower = adm.status.lowercase(Locale.US)
                    val isEnrolledOrConverted = statusLower == "enrolled" || statusLower == "converted"
                    val isPositive = statusLower == "approved" || isEnrolledOrConverted
                    val isRejected = statusLower == "rejected"
                    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text("${adm.applicantName} (${adm.targetClass})", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                                Text(adm.guardianName, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                                if (adm.phone.isNotBlank()) {
                                    Text(
                                        text = adm.phone,
                                        style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                        color = SarthiColors.InkMuted,
                                        maxLines = 1,
                                    )
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                StatusPill(
                                    adm.status.replaceFirstChar { it.uppercase(Locale.US) },
                                    when {
                                        isPositive -> SarthiColors.SuccessBg
                                        isRejected -> SarthiColors.DangerBg
                                        else -> SarthiColors.GoldSoft
                                    },
                                    when {
                                        isPositive -> SarthiColors.SuccessText
                                        isRejected -> SarthiColors.DangerText
                                        else -> SarthiColors.GoldDark
                                    },
                                )
                                if (canWriteStudents) {
                                    val isDeletingAdm = "admissions_del_${adm.id}" in busyKeys
                                    IconButton(
                                        onClick = { pendingDeleteAdmission = adm },
                                        enabled = !isDeletingAdm,
                                    ) {
                                        Icon(Icons.Outlined.Delete, contentDescription = "Delete admission enquiry", tint = SarthiColors.DangerText)
                                    }
                                }
                            }
                        }
                        if (!adm.documentKey.isNullOrBlank()) {
                            val docKey = adm.documentKey!!
                            OutlinedButton(
                                onClick = {
                                    docError = null
                                    openingDocKey = docKey
                                    docScope.launch {
                                        val res = vm?.presignDownloadUrl(docKey)
                                        openingDocKey = null
                                        res?.onSuccess { signedUrl ->
                                            runCatching {
                                                docContext.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(signedUrl)))
                                            }.onFailure {
                                                docError = "No viewer app found to open ${adm.documentName ?: "document"}."
                                            }
                                        }?.onFailure { err ->
                                            docError = err.message ?: "Could not open admission document."
                                        } ?: run { docError = "Document service unavailable." }
                                    }
                                },
                                enabled = openingDocKey != docKey,
                                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                            ) {
                                if (openingDocKey == docKey) {
                                    CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(8.dp))
                                    Text("Opening document...")
                                } else {
                                    Text("View Document: ${adm.documentName ?: "Admission document"}", maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                        if (canWriteStudents && !isEnrolledOrConverted && !isRejected) {
                            val isUpdating = "admission_${adm.id}" in busyKeys
                            Column(
                                modifier = Modifier.fillMaxWidth(),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                if (statusLower == "pending") {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        OutlinedButton(
                                            onClick = { onUpdateAdmissionStatus(adm, "approved") },
                                            enabled = !isUpdating && !isSavingStudent,
                                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                        ) { Text(if (isUpdating) "Saving..." else "Approve", maxLines = 1) }
                                        OutlinedButton(
                                            onClick = { pendingRejectAdmission = adm },
                                            enabled = !isUpdating && !isSavingStudent,
                                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                        ) { Text("Reject", maxLines = 1) }
                                    }
                                }
                                Button(
                                    onClick = {
                                        val (parsedClass, parsedSection) = splitClassTag(adm.targetClass, sectionsEnabled)
                                        convertSection = if (sectionsEnabled) {
                                            parsedSection.ifBlank {
                                                snapshot.classes.firstOrNull { it.name.equals(parsedClass.ifBlank { adm.targetClass }, ignoreCase = true) }?.section
                                                    ?: "A"
                                            }
                                        } else ""
                                        convertRollNo = ""
                                        convertEnrollmentType = "school"
                                        convertParentalConsent = false
                                        pendingConvertAdmission = adm
                                    },
                                    enabled = !isUpdating && !isSavingStudent,
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = SarthiColors.Navy,
                                        contentColor = Color.White,
                                    ),
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                ) {
                                    Icon(Icons.Outlined.PersonAdd, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text("Convert to Student", maxLines = 1)
                                }
                            }
                        }
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            }
        }
    }

    pendingConvertAdmission?.let { adm ->
        val (parsedClass, _) = splitClassTag(adm.targetClass, sectionsEnabled)
        val resolvedClass = parsedClass.ifBlank { adm.targetClass.trim().ifBlank { "Grade 1" } }
        AlertDialog(
            onDismissRequest = { if (!isSavingStudent) pendingConvertAdmission = null },
            title = { Text("Convert to Student", color = SarthiColors.Navy) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "Enroll ${adm.applicantName} into $resolvedClass and mark this enquiry as enrolled. A new Student ID will be allocated automatically.",
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.InkMuted,
                    )
                    Text(
                        "Guardian: ${adm.guardianName} · ${adm.phone}",
                        style = MaterialTheme.typography.labelMedium,
                        color = SarthiColors.Ink,
                    )
                    if (sectionsEnabled) {
                        SarthiDropdown(
                            label = "Section",
                            selectedValue = convertSection,
                            options = classSectionOptions,
                            onSelect = { convertSection = it },
                        )
                    }
                    if (snapshot.settings.hasCoaching == true) {
                        SarthiDropdown(
                            label = "Enrollment Type",
                            selectedValue = convertEnrollmentType,
                            options = listOf("school" to "School Student", "coaching" to "Coaching Student"),
                            onSelect = { convertEnrollmentType = it },
                        )
                    }
                    OutlinedTextField(
                        value = convertRollNo,
                        onValueChange = { convertRollNo = it },
                        label = { Text("Roll No (optional)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .toggleable(
                                value = convertParentalConsent,
                                role = Role.Checkbox,
                                onValueChange = { convertParentalConsent = it },
                            ),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Checkbox(checked = convertParentalConsent, onCheckedChange = null)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "Parental photo consent recorded",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkMuted,
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val onEnrolled: (Boolean) -> Unit = { ok ->
                            if (ok) {
                                onUpdateAdmissionStatus(adm, "enrolled")
                                pendingConvertAdmission = null
                            }
                        }
                        if (vm != null) {
                            vm.addStudentWithPhotoKey(
                                name = adm.applicantName,
                                className = resolvedClass,
                                section = if (sectionsEnabled) convertSection else "",
                                guardianName = adm.guardianName,
                                guardianPhone = adm.phone,
                                cardCode = "",
                                cardUid = "",
                                cardStatus = "active",
                                photoUrl = null,
                                photoR2Key = null,
                                parentalConsent = convertParentalConsent,
                                enrollmentType = convertEnrollmentType,
                                customStudentId = "",
                                customRollNo = convertRollNo,
                                dateOfBirth = "",
                                address = "",
                                onResult = onEnrolled,
                            )
                        } else {
                            onAddStudent(
                                adm.applicantName,
                                resolvedClass,
                                if (sectionsEnabled) convertSection else "",
                                adm.guardianName,
                                adm.phone,
                                "",
                                "",
                                "active",
                                null,
                                convertParentalConsent,
                                convertEnrollmentType,
                                "",
                                convertRollNo,
                                "",
                                "",
                                onEnrolled,
                            )
                        }
                    },
                    enabled = !isSavingStudent,
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                ) {
                    if (isSavingStudent) {
                        CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                    }
                    Text(if (isSavingStudent) "Enrolling..." else "Convert & Enroll")
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { pendingConvertAdmission = null },
                    enabled = !isSavingStudent,
                ) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }

    pendingRejectAdmission?.let { adm ->
        SarthiConfirmBottomSheet(
            title = "Reject Admission Enquiry?",
            message = "Mark ${adm.applicantName}'s admission enquiry for ${adm.targetClass} as rejected?",
            confirmLabel = "Reject Enquiry",
            isDestructive = true,
            onConfirm = {
                pendingRejectAdmission = null
                onUpdateAdmissionStatus(adm, "rejected")
            },
            onDismiss = { pendingRejectAdmission = null },
        )
    }

    pendingDeleteAdmission?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDeleteAdmission = null },
            title = { Text("Delete Admission Enquiry?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Permanently delete the admission enquiry for ${target.applicantName} (${target.targetClass})? This cannot be undone.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingDeleteAdmission = null
                        vm?.deleteCollectionRecord("admissions", target.id, target.applicantName)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.DangerText, contentColor = Color.White),
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteAdmission = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }
}

@Composable
private fun ClassesSubSection(
    snapshot: ErpSnapshot,
    isSaving: Boolean,
    isSavingSettings: Boolean,
    canWriteClasses: Boolean,
    onSaveClass: (SchoolClass, (Boolean) -> Unit) -> Unit,
    onSaveSettings: (SchoolSettings, (Boolean) -> Unit) -> Unit,
) {
    val sectionsEnabled = snapshot.settings.areSectionsEnabled()
    val vm = rememberSarthiViewModel()
    val focusManager = LocalFocusManager.current
    var editing by remember { mutableStateOf<SchoolClass?>(null) }
    var pendingDeleteClass by remember { mutableStateOf<SchoolClass?>(null) }
    var formOpen by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var section by remember { mutableStateOf(if (sectionsEnabled) "A" else "") }
    var teacherId by remember { mutableStateOf("") }
    var monthlyFee by remember { mutableStateOf("") }
    var capacity by remember { mutableStateOf("") }
    var coTeachers by remember { mutableStateOf<List<String>>(emptyList()) }

    val teacherOptions = remember(snapshot.staff) {
        listOf("" to "Unassigned") + snapshot.staff.map { it.id to "${it.name} (${it.role})" }
    }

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
                    "Classes & Class Teachers (${snapshot.classes.size})",
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).padding(end = 12.dp),
                )
                if (canWriteClasses) {
                    OutlinedButton(
                        onClick = {
                            editing = null; name = ""; section = if (sectionsEnabled) "A" else ""; teacherId = ""; monthlyFee = ""; capacity = ""; coTeachers = emptyList()
                            formOpen = !formOpen
                        },
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) {
                        Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            if (formOpen) "Close" else "Add Class",
                            maxLines = 1,
                            softWrap = false,
                        )
                    }
                }
            }

            if (formOpen && canWriteClasses) {
                Surface(color = SarthiColors.SurfaceSubtle, shape = MaterialTheme.shapes.small, border = BorderStroke(1.dp, SarthiColors.Border)) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Surface(
                            color = SarthiColors.SurfaceWhite,
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, SarthiColors.Border),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                                    Text("Keep Sections (A, B, C...)?", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                                    Text(
                                        if (sectionsEnabled) "ON: This school uses sections inside classes."
                                        else "OFF: Sections are hidden everywhere — only Classes are used.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkSubtle,
                                    )
                                }
                                Switch(
                                    checked = sectionsEnabled,
                                    enabled = !isSavingSettings,
                                    onCheckedChange = { enabled ->
                                        onSaveSettings(snapshot.settings.copy(sectionsEnabled = enabled)) { ok ->
                                            if (ok) {
                                                if (!enabled) section = ""
                                                else if (section.isBlank()) section = "A"
                                            }
                                        }
                                    },
                                )
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = name,
                                onValueChange = { name = it },
                                label = { Text("Class (e.g., Grade 5)") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                                keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                                modifier = Modifier.weight(1f),
                            )
                            if (sectionsEnabled) {
                                SarthiDropdown(
                                    label = "Section",
                                    selectedValue = section.ifBlank { "A" },
                                    options = DEFAULT_SECTIONS.map { it to it },
                                    onSelect = { section = it },
                                    modifier = Modifier.weight(0.6f),
                                )
                            }
                        }
                        SarthiDropdown(
                            label = "Class Teacher",
                            selectedValue = teacherId,
                            options = teacherOptions,
                            onSelect = { teacherId = it },
                        )
                        SarthiNumericField(
                            value = monthlyFee,
                            onValueChange = { monthlyFee = it },
                            label = "Monthly Fee (₹)",
                            decimal = true,
                            minValue = 0.0,
                            supportingText = if (editing != null) "Leave blank to keep the current fee; type 0 for a free class." else null,
                            imeAction = ImeAction.Done,
                            keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        SarthiNumericField(
                            value = capacity,
                            onValueChange = { capacity = it },
                            label = "Capacity (blank = Unlimited)",
                            minValue = 1.0,
                            imeAction = ImeAction.Done,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Text("Co-teachers / Managers", style = MaterialTheme.typography.labelMedium, color = SarthiColors.Navy)
                        if (snapshot.staff.isEmpty()) {
                            Text("Add staff first to assign co-teachers.", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                        } else {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                items(snapshot.staff) { member ->
                                    val selected = coTeachers.contains(member.name)
                                    FilterChip(
                                        selected = selected,
                                        onClick = {
                                            coTeachers = if (selected) coTeachers - member.name else coTeachers + member.name
                                        },
                                        label = { Text(member.name) },
                                    )
                                }
                            }
                        }
                        Button(
                            onClick = {
                                val t = snapshot.staff.firstOrNull { it.id == teacherId }
                                val resolvedSection = if (sectionsEnabled) section.trim().ifBlank { "A" } else (editing?.section.orEmpty())
                                onSaveClass(
                                    (editing ?: SchoolClass()).copy(
                                        name = name.trim(),
                                        section = resolvedSection,
                                        classTeacherId = t?.id,
                                        teacherName = t?.name.orEmpty(),
                                        // Blank keeps the existing fee (new class: model default); typed 0 stays 0.
                                        monthlyFee = monthlyFee.parseOptionalDouble() ?: (editing?.monthlyFee ?: 0.0),
                                        capacity = capacity.parseOptionalInt()?.takeIf { it > 0 },
                                        coTeachers = coTeachers,
                                    )
                                ) { ok ->
                                    if (ok) {
                                        formOpen = false
                                        editing = null
                                    }
                                }
                            },
                            enabled = !isSaving && name.isNotBlank(),
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) {
                            if (isSaving) {
                                CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Saving...")
                            } else {
                                Text(if (editing != null) "Save Class" else if (sectionsEnabled) "Create Class / Section" else "Create Class")
                            }
                        }
                    }
                }
            }

            if (snapshot.classes.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Outlined.School,
                    title = "No Classes Yet",
                    message = "Add your first class to organize students and assign class teachers.",
                    actionLabel = if (canWriteClasses) "Add Class" else null,
                    onAction = if (canWriteClasses) {
                        {
                            editing = null
                            name = ""
                            section = if (sectionsEnabled) "A" else ""
                            teacherId = ""
                            monthlyFee = ""
                            capacity = ""
                            coTeachers = emptyList()
                            formOpen = true
                        }
                    } else null,
                )
            } else {
                snapshot.classes.forEach { cls ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            if (sectionsEnabled && cls.section.isNotBlank()) "${cls.name} – Section ${cls.section}" else cls.name,
                            style = MaterialTheme.typography.labelLarge,
                            color = SarthiColors.Ink,
                        )
                        Text(
                            "Class Teacher: ${cls.teacherName.ifBlank { "Unassigned" }} · Fee ₹${cls.monthlyFee.toInt()}/mo · Capacity ${cls.capacity?.toString() ?: "Unlimited"}${if (!cls.coTeachers.isNullOrEmpty()) " · Co-teachers: ${cls.coTeachers!!.joinToString(", ")}" else ""}",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                    }
                    if (canWriteClasses) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton(onClick = {
                                editing = cls
                                name = cls.name
                                section = cls.section
                                teacherId = cls.classTeacherId.orEmpty()
                                monthlyFee = numericTextOrEmpty(cls.monthlyFee)
                                capacity = cls.capacity?.toString().orEmpty()
                                coTeachers = cls.coTeachers.orEmpty()
                                formOpen = true
                            }) {
                                Icon(Icons.Outlined.Edit, contentDescription = "Edit class", tint = SarthiColors.Navy)
                            }
                            IconButton(onClick = { pendingDeleteClass = cls }) {
                                Icon(Icons.Outlined.Delete, contentDescription = "Delete class", tint = SarthiColors.DangerText)
                            }
                        }
                    }
                }
                HorizontalDivider(color = SarthiColors.Border)
                }
            }
        }
    }

    pendingDeleteClass?.let { target ->
        val classLabel = formatClassLabel(target.name, target.section, sectionsEnabled)
        AlertDialog(
            onDismissRequest = { pendingDeleteClass = null },
            title = { Text("Delete Class?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Permanently delete $classLabel? Existing students will keep their class text until reassigned.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingDeleteClass = null
                        vm?.deleteCollectionRecord("classes", target.id, classLabel)
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.DangerText, contentColor = Color.White),
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteClass = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }
}

@Composable
private fun StaffSubSection(
    snapshot: ErpSnapshot,
    isSaving: Boolean,
    canWriteStaff: Boolean,
    lastScannedNfcCode: String?,
    readerManager: NfcReaderManager?,
    onRegistrationScanChanged: (((CardReadResult) -> Unit)?) -> Unit,
    onSaveStaff: (StaffRecord, (Boolean) -> Unit) -> Unit,
) {
    val vm = rememberSarthiViewModel()
    val focusManager = LocalFocusManager.current
    var formOpen by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<StaffRecord?>(null) }
    var pendingDeleteStaff by remember { mutableStateOf<StaffRecord?>(null) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var role by remember { mutableStateOf("teacher") }
    var phone by remember { mutableStateOf("") }
    var cardCode by remember { mutableStateOf("") }
    var cardUid by remember { mutableStateOf("") }
    var selectedClasses by remember { mutableStateOf<List<String>>(emptyList()) }
    var selectedSubjects by remember { mutableStateOf<List<String>>(emptyList()) }
    var customSubject by remember { mutableStateOf("") }
    var department by remember { mutableStateOf("") }
    var salary by remember { mutableStateOf("") }
    var leaveBalance by remember { mutableStateOf("") }
    var selectedModules by remember { mutableStateOf<List<String>>(listOf("attendance", "academics", "notices")) }
    var payslipStaff by remember { mutableStateOf<StaffRecord?>(null) }
    var leaveTargetId by remember { mutableStateOf("") }
    var leaveDate by remember { mutableStateOf("") }
    var leaveReason by remember { mutableStateOf("") }
    var photoUrl by remember { mutableStateOf<String?>(null) }
    var photoR2Key by remember { mutableStateOf<String?>(null) }
    var pendingDeletedPhotoKey by remember { mutableStateOf<String?>(null) }

    val sectionsEnabled = snapshot.settings.areSectionsEnabled()
    val availableClassKeys = remember(snapshot.classes, sectionsEnabled) {
        snapshot.classes.map { formatClassLabel(it.name, it.section, sectionsEnabled) }
            .filter { it.isNotBlank() }
            .distinct()
    }
    val staffDuplicateOwner = remember(cardUid, snapshot.students, snapshot.staff, editing) {
        val normalized = ApduProtocol.normalizeNfcIdentifier(cardUid)
        if (normalized.isBlank()) null
        else {
            snapshot.students.firstOrNull {
                ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalized
            }?.let { "Student: ${it.name} (${it.loginId})" }
                ?: snapshot.staff.firstOrNull {
                    it.id != editing?.id && ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalized
                }?.let { "Staff: ${it.name}" }
        }
    }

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
                Text("Teachers & Staff (${snapshot.staff.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                if (canWriteStaff) {
                    OutlinedButton(
                        onClick = {
                            editing = null; name = ""; email = ""; role = "teacher"; phone = ""; cardCode = ""; cardUid = ""
                            selectedClasses = emptyList(); selectedSubjects = emptyList(); department = ""; salary = ""; leaveBalance = ""; selectedModules = listOf("attendance", "academics", "notices")
                            photoUrl = null; photoR2Key = null; pendingDeletedPhotoKey = null
                            formOpen = !formOpen
                        },
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) {
                        Icon(Icons.Outlined.PersonAdd, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(if (formOpen) "Close" else "Add Staff")
                    }
                }
            }

            if (formOpen && canWriteStaff) {
                Surface(color = SarthiColors.SurfaceSubtle, shape = MaterialTheme.shapes.small, border = BorderStroke(1.dp, SarthiColors.Border)) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = if (editing != null) "Edit Staff · ${editing!!.loginId}" else "Add Teacher / Staff",
                            style = MaterialTheme.typography.labelLarge,
                            color = SarthiColors.Navy,
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, SarthiColors.Border),
                                color = SarthiColors.SurfaceWhite,
                                modifier = Modifier
                                    .width(60.dp)
                                    .aspectRatio(3f / 4f),
                            ) {
                                SmartSchoolImage(
                                    url = photoUrl,
                                    contentDescription = "Staff photo preview",
                                    modifier = Modifier.fillMaxSize(),
                                ) {
                                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                        Icon(Icons.Outlined.Person, contentDescription = null, tint = SarthiColors.InkSubtle)
                                    }
                                }
                            }
                            UnifiedFileUploaderBar(
                                label = "Passport Photo (3:4)",
                                folder = "staff",
                                enabled = canWriteStaff,
                                allowDocuments = false,
                                allowCrop = true,
                                defaultAspectRatio = 3f / 4f,
                                currentUrl = photoUrl,
                                currentName = photoR2Key?.substringAfterLast('/') ?: if (!photoUrl.isNullOrBlank()) "Staff Photo" else null,
                                onUploadBytes = { fileName, contentType, bytes, width, height, magicHex ->
                                    vm?.uploadMediaToR2("staff", fileName, contentType, bytes, width, height, magicHex)
                                        ?: Result.failure(IllegalStateException("Upload service unavailable."))
                                },
                                onUploaded = { res ->
                                    val prevKey = photoR2Key?.takeIf { it.isNotBlank() && it != res.key }
                                    if (prevKey != null) pendingDeletedPhotoKey = prevKey
                                    photoUrl = res.url
                                    photoR2Key = res.key.takeIf { it.isNotBlank() }
                                },
                                onRemove = {
                                    photoR2Key?.takeIf { it.isNotBlank() }?.let { pendingDeletedPhotoKey = it }
                                    photoUrl = null
                                    photoR2Key = null
                                },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        OutlinedTextField(
                            value = name,
                            onValueChange = { name = it },
                            label = { Text("Full Name") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = email,
                            onValueChange = { email = it },
                            label = { Text("Google Login Email (links teacher account)") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SarthiDropdown(
                                label = "Role",
                                selectedValue = role,
                                options = listOf("teacher" to "Teacher", "staff" to "Staff", "executive" to "Executive"),
                                onSelect = { role = it },
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedTextField(
                                value = phone,
                                onValueChange = { phone = it },
                                label = { Text("Phone") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                                modifier = Modifier.weight(1f),
                            )
                        }
                        Text("Assigned Classes", style = MaterialTheme.typography.labelMedium, color = SarthiColors.Navy)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(availableClassKeys) { clsKey ->
                                val selected = selectedClasses.contains(clsKey)
                                FilterChip(
                                    selected = selected,
                                    onClick = {
                                        selectedClasses = if (selected) selectedClasses - clsKey else selectedClasses + clsKey
                                    },
                                    label = { Text(clsKey) },
                                )
                            }
                        }
                        Text("Assigned Subjects", style = MaterialTheme.typography.labelMedium, color = SarthiColors.Navy)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            val allSubs = (DEFAULT_SUBJECTS + selectedSubjects).distinct()
                            items(allSubs) { sub ->
                                val selected = selectedSubjects.contains(sub)
                                FilterChip(
                                    selected = selected,
                                    onClick = {
                                        selectedSubjects = if (selected) selectedSubjects - sub else selectedSubjects + sub
                                    },
                                    label = { Text(sub) },
                                )
                            }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(
                                value = customSubject,
                                onValueChange = { customSubject = it },
                                label = { Text("Add custom subject") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
                                keyboardActions = KeyboardActions(onDone = {
                                    val s = customSubject.trim()
                                    if (s.isNotBlank() && !selectedSubjects.contains(s)) {
                                        selectedSubjects = selectedSubjects + s
                                    }
                                    customSubject = ""
                                    focusManager.clearFocus()
                                }),
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedButton(
                                onClick = {
                                    val s = customSubject.trim()
                                    if (s.isNotBlank() && !selectedSubjects.contains(s)) {
                                        selectedSubjects = selectedSubjects + s
                                    }
                                    customSubject = ""
                                },
                                modifier = Modifier.heightIn(min = 48.dp),
                            ) { Text("Add") }
                        }
                        OutlinedTextField(
                            value = department,
                            onValueChange = { department = it },
                            label = { Text("Department") },
                            placeholder = { Text(if (role == "teacher") "Academics" else "Administration") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SarthiNumericField(
                                value = salary,
                                onValueChange = { salary = it },
                                label = "Monthly Salary (₹)",
                                decimal = true,
                                minValue = 0.0,
                                modifier = Modifier.weight(1f),
                            )
                            SarthiNumericField(
                                value = leaveBalance,
                                onValueChange = { leaveBalance = it },
                                label = "Leave Balance (days)",
                                minValue = 0.0,
                                imeAction = ImeAction.Done,
                                modifier = Modifier.weight(1f),
                            )
                        }
                        Text("Granted ERP Modules", style = MaterialTheme.typography.labelMedium, color = SarthiColors.Navy)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(listOf("billing", "admissions", "attendance", "academics", "notices", "inventory", "library", "cms")) { module ->
                                val selected = selectedModules.contains(module)
                                FilterChip(
                                    selected = selected,
                                    onClick = {
                                        selectedModules = if (selected) selectedModules - module else selectedModules + module
                                    },
                                    label = { Text(module.replaceFirstChar { it.uppercase(Locale.US) }) },
                                )
                            }
                        }
                        NfcRegisterStrip(
                            cardUid = cardUid,
                            cardCode = cardCode,
                            lastScannedNfcCode = lastScannedNfcCode,
                            readerManager = readerManager,
                            duplicateOwner = staffDuplicateOwner,
                            onRegistrationScanChanged = onRegistrationScanChanged,
                            onUidCaptured = { uid, code ->
                                cardUid = uid
                                if (cardCode.isBlank()) cardCode = code
                            },
                        )
                        Button(
                            onClick = {
                                val normUid = ApduProtocol.normalizeNfcIdentifier(cardUid)
                                onSaveStaff(
                                    (editing ?: StaffRecord()).copy(
                                        name = name.trim(),
                                        email = email.trim().ifBlank { null },
                                        role = role,
                                        phone = phone.trim(),
                                        cardCode = cardCode.trim(),
                                        cardUid = normUid.ifBlank { null },
                                        department = department.trim().ifBlank { if (role == "teacher") "Academics" else "Administration" },
                                        // Blank keeps existing values; typed 0 stays 0.
                                        salary = salary.parseOptionalDouble() ?: (editing?.salary ?: 0.0),
                                        leaveBalance = leaveBalance.parseOptionalInt() ?: (editing?.leaveBalance ?: 0),
                                        assignedClasses = selectedClasses,
                                        assignedSubjects = selectedSubjects,
                                        modules = selectedModules,
                                        photoUrl = photoUrl?.takeIf { it.isNotBlank() },
                                        photoR2Key = photoR2Key?.takeIf { it.isNotBlank() },
                                    )
                                ) { ok ->
                                    if (ok) {
                                        val deletedKey = pendingDeletedPhotoKey
                                        pendingDeletedPhotoKey = null
                                        if (!deletedKey.isNullOrBlank()) {
                                            vm?.deleteR2Object(deletedKey)
                                        }
                                        formOpen = false
                                        editing = null
                                        photoUrl = null
                                        photoR2Key = null
                                    }
                                }
                            },
                            enabled = !isSaving && name.isNotBlank() && staffDuplicateOwner == null,
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) {
                            if (isSaving) {
                                CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("Saving...")
                            } else {
                                Text(if (editing != null) "Save Staff Changes" else "Save Staff Member")
                            }
                        }
                    }
                }
            }

            if (snapshot.staff.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Outlined.Person,
                    title = "No Staff Members",
                    message = "Add teachers and staff members to assign classes and subjects.",
                    actionLabel = if (canWriteStaff) "Add Staff" else null,
                    onAction = if (canWriteStaff) {
                        {
                            editing = null
                            name = ""
                            email = ""
                            role = "teacher"
                            phone = ""
                            cardCode = ""
                            cardUid = ""
                            selectedClasses = emptyList()
                            selectedSubjects = emptyList()
                            department = ""; salary = ""; leaveBalance = ""
                            selectedModules = listOf("attendance", "academics", "notices")
                            photoUrl = null
                            photoR2Key = null
                            pendingDeletedPhotoKey = null
                            formOpen = true
                        }
                    } else null,
                )
            } else {
                snapshot.staff.forEach { stf ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, SarthiColors.Border),
                        color = SarthiColors.SurfaceSubtle,
                        modifier = Modifier
                            .width(40.dp)
                            .aspectRatio(3f / 4f),
                    ) {
                        SmartSchoolImage(
                            url = stf.photoUrl,
                            contentDescription = "${stf.name} photo",
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                Icon(Icons.Outlined.Person, contentDescription = null, tint = SarthiColors.InkSubtle, modifier = Modifier.size(20.dp))
                            }
                        }
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text("${stf.name} · ${stf.role.uppercase()}", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                        if (!stf.email.isNullOrBlank()) {
                            Text(stf.email!!, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                        }
                        Text(
                            "${stf.department.ifBlank { "No department" }} · Salary ₹${stf.salary.toInt()} · Leave bal: ${stf.leaveBalance}",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                        TextButton(onClick = { payslipStaff = stf }) { Text("View Payslip") }
                        if (stf.assignedSubjects.isNotEmpty() || stf.assignedClasses.isNotEmpty()) {
                            val displayClasses = stf.assignedClasses
                                .map { splitClassTag(it, sectionsEnabled).let { (c, s) -> formatClassLabel(c, s, sectionsEnabled) } }
                                .filter { it.isNotBlank() }
                                .distinct()
                            Text(
                                text = listOfNotNull(
                                    displayClasses.takeIf { it.isNotEmpty() }?.joinToString(", "),
                                    stf.assignedSubjects.takeIf { it.isNotEmpty() }?.joinToString(", "),
                                ).joinToString(" · "),
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = SarthiColors.GoldDark,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    if (canWriteStaff) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconButton(onClick = {
                                editing = stf
                                name = stf.name
                                email = stf.email.orEmpty()
                                role = stf.role
                                phone = stf.phone
                                cardCode = stf.cardCode
                                cardUid = stf.cardUid.orEmpty()
                                selectedClasses = stf.assignedClasses
                                selectedSubjects = stf.assignedSubjects
                                department = stf.department
                                salary = numericTextOrEmpty(stf.salary)
                                leaveBalance = numericTextOrEmpty(stf.leaveBalance)
                                selectedModules = stf.modules
                                photoUrl = stf.photoUrl
                                photoR2Key = stf.photoR2Key
                                pendingDeletedPhotoKey = null
                                formOpen = true
                            }) {
                                Icon(Icons.Outlined.Edit, contentDescription = "Edit staff", tint = SarthiColors.Navy)
                            }
                            IconButton(onClick = { pendingDeleteStaff = stf }) {
                                Icon(Icons.Outlined.Delete, contentDescription = "Delete staff", tint = SarthiColors.DangerText)
                            }
                        }
                    }
                }
                HorizontalDivider(color = SarthiColors.Border)
                }
            }

            HorizontalDivider(color = SarthiColors.Border)
            Text("Staff Leave Requests", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
            val allLeave = snapshot.staff.flatMap { member -> member.leaveRequests.map { member to it } }
            if (allLeave.isEmpty()) {
                Text("No staff leave requests waiting for review.", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
            } else {
                allLeave.take(25).forEach { (member, leave) ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("${member.name} · ${leave.date}", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                            Text("${leave.reason} · ${leave.status.replaceFirstChar { it.uppercase(Locale.US) }}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                        }
                        if (canWriteStaff && leave.status == "pending") {
                            TextButton(
                                enabled = !isSaving,
                                modifier = Modifier.heightIn(min = 48.dp),
                                onClick = {
                                    onSaveStaff(member.copy(
                                        leaveBalance = maxOf(0, member.leaveBalance - 1),
                                        leaveRequests = member.leaveRequests.map { r -> if (r.id == leave.id) r.copy(status = "approved") else r },
                                    )) {}
                                },
                            ) { Text("Approve", maxLines = 1, softWrap = false) }
                            TextButton(
                                enabled = !isSaving,
                                onClick = {
                                    onSaveStaff(member.copy(
                                        leaveRequests = member.leaveRequests.map { r -> if (r.id == leave.id) r.copy(status = "rejected") else r },
                                    )) {}
                                },
                            ) { Text("Reject", color = SarthiColors.DangerText, maxLines = 1, softWrap = false) }
                        }
                    }
                }
            }
            if (canWriteStaff && snapshot.staff.isNotEmpty()) {
                SarthiDropdown(
                    label = "New Leave For",
                    selectedValue = leaveTargetId,
                    options = listOf("" to "Select staff") + snapshot.staff.map { it.id to it.name },
                    onSelect = { leaveTargetId = it },
                )
                SarthiDateField(
                    value = leaveDate,
                    onValueChange = { leaveDate = it },
                    label = "Leave Date *",
                    required = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = leaveReason,
                    onValueChange = { leaveReason = it },
                    label = { Text("Reason *") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = {
                        val target = snapshot.staff.firstOrNull { it.id == leaveTargetId }
                        if (target != null) {
                            onSaveStaff(target.copy(
                                leaveRequests = listOf(
                                    LeaveRequest(id = newRecordId("lv"), date = leaveDate.trim(), reason = leaveReason.trim(), status = "pending")
                                ) + target.leaveRequests,
                            )) { ok ->
                                if (ok) { leaveDate = ""; leaveReason = "" }
                            }
                        }
                    },
                    enabled = !isSaving && leaveTargetId.isNotBlank() && leaveDate.isNotBlank() && leaveReason.isNotBlank(),
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                ) { Text("Submit Leave Request") }
            }
        }
    }

    payslipStaff?.let { stf ->
        val payslipContext = LocalContext.current
        AlertDialog(
            onDismissRequest = { payslipStaff = null },
            title = { Text("Salary Payslip", color = SarthiColors.Navy) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Employee: ${stf.name} (${stf.loginId})")
                    Text("Role: ${stf.role} · Department: ${stf.department.ifBlank { "-" }}")
                    Text("Leave Balance: ${stf.leaveBalance} days")
                    Text("Monthly Salary: ₹${stf.salary.toInt()}", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    if (stf.leaveRequests.isNotEmpty()) {
                        Text("Leave requests: ${stf.leaveRequests.count { it.status == "pending" }} pending, ${stf.leaveRequests.count { it.status == "approved" }} approved, ${stf.leaveRequests.count { it.status == "rejected" }} rejected")
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val text = "Salary Payslip\nEmployee: ${stf.name} (${stf.loginId})\nDepartment: ${stf.department}\nLeave Balance: ${stf.leaveBalance} days\nMonthly Salary: ₹${stf.salary.toInt()}"
                    runCatching {
                        payslipContext.startActivity(
                            Intent.createChooser(
                                Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_SUBJECT, "Payslip - ${stf.name}")
                                    putExtra(Intent.EXTRA_TEXT, text)
                                },
                                "Share payslip",
                            )
                        )
                    }
                }) { Text("Share") }
            },
            dismissButton = {
                TextButton(onClick = { payslipStaff = null }) { Text("Close", color = SarthiColors.Navy) }
            },
        )
    }

    pendingDeleteStaff?.let { target ->
        AlertDialog(
            onDismissRequest = { pendingDeleteStaff = null },
            title = { Text("Delete Staff Member?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Permanently delete ${target.name} (${target.role.uppercase()}) from the staff directory? This cannot be undone.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingDeleteStaff = null
                        vm?.deleteCollectionRecord("staff", target.id, target.name)
                        target.photoR2Key?.takeIf { it.isNotBlank() }?.let { vm?.deleteR2Object(it) }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.DangerText, contentColor = Color.White),
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDeleteStaff = null }) {
                    Text("Cancel", color = SarthiColors.Navy)
                }
            },
        )
    }
}
