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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.LocalOffer
import androidx.compose.material.icons.outlined.NotificationsActive
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.model.BillingSettingsDto
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.FeeOfferDto
import com.successsarthi.app.data.model.FeePaymentSubmissionDto
import com.successsarthi.app.data.model.FeeReminderResponse
import com.successsarthi.app.data.model.SmsStatusDto
import com.successsarthi.app.data.model.smsDiagnosticsLabel
import com.successsarthi.app.data.model.smsReminderLabel
import com.successsarthi.app.data.model.unknownFeeBannerText
import com.successsarthi.app.data.model.areSectionsEnabled
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.data.model.formatPaiseInr
import com.successsarthi.app.data.model.formatPeriodLabel
import com.successsarthi.app.data.model.isValidEmailAddress
import com.successsarthi.app.data.model.isValidGuardianPhone
import com.successsarthi.app.data.model.normalizeGuardianPhones
import com.successsarthi.app.data.model.rupeesTextToPaise
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.KpiCard
import com.successsarthi.app.ui.components.SarthiDateField
import com.successsarthi.app.ui.components.SarthiDropdown
import com.successsarthi.app.ui.components.SarthiNumericField
import com.successsarthi.app.ui.components.isValidIsoDateOrBlank
import com.successsarthi.app.ui.components.parseOptionalInt
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.UnifiedFileUploaderBar
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.state.SarthiViewModel
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun AdminStudentFeeOverviewTab(
    snapshot: ErpSnapshot,
    state: SarthiUiState,
    vm: SarthiViewModel?,
) {
    val sectionsEnabled = snapshot.settings.areSectionsEnabled()
    val studentOptions = remember(snapshot.students, sectionsEnabled) {
        snapshot.students.map {
            it.id to "${it.name} · ${formatClassLabel(it.className, it.section, sectionsEnabled)} (${it.loginId})"
        }
    }
    var selectedStudentId by remember(snapshot.students) {
        mutableStateOf(snapshot.students.firstOrNull()?.id.orEmpty())
    }
    var showReminderDialog by remember { mutableStateOf(false) }
    var lastReminderResponse by remember(selectedStudentId) { mutableStateOf<FeeReminderResponse?>(null) }

    LaunchedEffect(selectedStudentId) {
        if (selectedStudentId.isNotBlank()) {
            vm?.loadAdminStudentFeeOverview(selectedStudentId)
        }
    }

    val overview = state.adminStudentFeeOverview
    val selectedStudentRecord = remember(snapshot.students, overview?.student, selectedStudentId) {
        overview?.student ?: snapshot.students.firstOrNull { it.id == selectedStudentId }
    }
    val enrollment = overview?.enrollment
    val summary = overview?.summary
    val invoices = overview?.invoices.orEmpty()
    val unpaidPeriods = (overview?.feeDto?.monthlyLedger ?: overview?.monthlyLedger)?.rows?.filter { (it.outstandingPaise ?: 0L) > 0L }?.map { it.period }.orEmpty()
    val allGuardianPhones = remember(selectedStudentRecord) {
        if (selectedStudentRecord == null) emptyList()
        else normalizeGuardianPhones(selectedStudentRecord.guardianPhone, selectedStudentRecord.guardianPhones)
    }
    val admissionTypeLabel = if ((enrollment?.admissionType ?: selectedStudentRecord?.admissionType).equals("old", ignoreCase = true)) {
        "Old Student"
    } else {
        "New Student"
    }
    val joiningDateDisplay = enrollment?.joiningDate?.takeIf { it.isNotBlank() }
        ?: selectedStudentRecord?.joiningDate?.takeIf { it.isNotBlank() }
        ?: enrollment?.enrollmentDate?.takeIf { it.isNotBlank() }
    val pendingFromDisplay = enrollment?.pendingFromMonth?.takeIf { it.isNotBlank() }
        ?: selectedStudentRecord?.pendingFromMonth?.takeIf { it.isNotBlank() }
        ?: enrollment?.startPeriod?.takeIf { it.isNotBlank() }
    val monthlyFeePaise = enrollment?.monthlyFeePaise?.takeIf { it > 0L }
        ?: summary?.monthlyFeePaise?.takeIf { it > 0L }
        ?: 0L
    val unknownFeePeriods = overview?.monthlyLedger?.unknownFeePeriods
        ?.takeIf { it.isNotEmpty() }
        ?: summary?.unknownFeePeriods.orEmpty()
    val reconciliationNotes = (overview?.reconciliation
        ?.takeIf { it.isNotEmpty() }
        ?: overview?.monthlyLedger?.reconciliation.orEmpty())
        .filter {
            it.code == "start_period_differs_from_joining_month" ||
                it.code == "unknown_historical_fee"
        }
        .map { it.detail }
        .filter { it.isNotBlank() }
        .distinct()
    val openingBalancePaise = enrollment?.openingBalancePaise?.takeIf { it > 0L }
        ?: selectedStudentRecord?.openingBalancePaise?.takeIf { it > 0L }
        ?: summary?.openingBalancePaise?.takeIf { it > 0L }
        ?: 0L

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!state.adminFeeError.isNullOrBlank()) {
            InlineNoticeBanner(state.adminFeeError, isError = true)
        }
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text("Student Financial Overview", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                if (studentOptions.isNotEmpty()) {
                    SarthiDropdown(
                        label = "Select Student",
                        selectedValue = selectedStudentId,
                        options = studentOptions,
                        onSelect = { selectedStudentId = it },
                    )
                }
                if (selectedStudentRecord != null) {
                    Surface(
                        color = SarthiColors.SurfaceSubtle,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, SarthiColors.Border),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text("Admission & Guardian Contacts", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                                StatusPill(
                                    admissionTypeLabel,
                                    if (admissionTypeLabel == "Old Student") SarthiColors.WarningBg else SarthiColors.InfoBg,
                                    if (admissionTypeLabel == "Old Student") SarthiColors.WarningText else SarthiColors.InfoText,
                                )
                            }
                            if (!joiningDateDisplay.isNullOrBlank()) {
                                Text("Joining Date: $joiningDateDisplay", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                            }
                            if (!pendingFromDisplay.isNullOrBlank()) {
                                Text("Pending From: ${formatPeriodLabel(pendingFromDisplay)}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                            }
                            if (monthlyFeePaise > 0L || openingBalancePaise > 0L) {
                                Text(
                                    buildList {
                                        if (monthlyFeePaise > 0L) add("Monthly ${formatPaiseInr(monthlyFeePaise)}")
                                        if (openingBalancePaise > 0L) add("Lump-Sum / Opening ${formatPaiseInr(openingBalancePaise)}")
                                    }.joinToString(" · "),
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.Navy,
                                )
                            }
                            if (allGuardianPhones.isNotEmpty()) {
                                Text("Phones: ${allGuardianPhones.joinToString(", ")}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                            }
                            if (!selectedStudentRecord.guardianEmail.isNullOrBlank()) {
                                Text("Email: ${selectedStudentRecord.guardianEmail}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                            }
                        }
                    }
                }
                if (state.adminFeeLoading) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                }
                unknownFeeBannerText(
                    unknownFeePeriods,
                    summary?.outstandingPaise,
                    "billing",
                )?.let { banner ->
                    InlineNoticeBanner(
                        message = (listOf(banner) + reconciliationNotes).joinToString("\n"),
                    )
                }
                if (summary != null) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        KpiCard(
                            label = "Outstanding",
                            value = formatPaiseInr(summary.outstandingPaise),
                            accent = if (summary.outstandingPaise > 0L) SarthiColors.GoldDark else SarthiColors.SuccessText,
                            modifier = Modifier.weight(1f),
                        )
                        KpiCard(
                            label = "Verified",
                            value = formatPaiseInr(summary.totalVerifiedPaise),
                            accent = SarthiColors.SuccessText,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        KpiCard(
                            label = "Pending Verify",
                            value = formatPaiseInr(summary.pendingVerificationPaise),
                            accent = SarthiColors.WarningText,
                            modifier = Modifier.weight(1f),
                        )
                        KpiCard(
                            label = "Advance",
                            value = formatPaiseInr(summary.advanceBalancePaise),
                            accent = SarthiColors.InfoText,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
                lastReminderResponse?.let { resp ->
                    val smsLabel = smsReminderLabel(
                        status = resp.smsStatus,
                        missing = resp.smsMissing,
                        error = resp.smsReason,
                        recipientCount = resp.sms?.recipients?.size
                            ?: resp.selectedPhones.size,
                        selected = resp.sms?.selected ?: false,
                    )
                    val emailLabel = if (resp.emailQueued || resp.emailStatus == "sent" || resp.emailStatus == "queued") {
                        "Email: queued"
                    } else {
                        "Email: ${resp.emailStatus ?: "skipped"}"
                    }
                    val unknownBanner = unknownFeeBannerText(
                        resp.unknownFeePeriods,
                        resp.outstandingPaise,
                        "result",
                    )
                    InlineNoticeBanner(
                        message = listOfNotNull(
                            "Reminder processed · Portal " +
                                (if (resp.portalSent) "notified" else "not selected") +
                                " · $emailLabel · $smsLabel",
                            unknownBanner,
                        ).joinToString("\n"),
                        isSuccess = resp.ok && resp.smsStatus != "failed" &&
                            resp.smsStatus != "disabled" &&
                            resp.smsStatus != "skipped_unconfigured",
                    )
                }
                if (unpaidPeriods.isNotEmpty() || openingBalancePaise > 0L) {
                    Button(
                        onClick = { showReminderDialog = true },
                        enabled = !state.isBusy("fee_remind"),
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Icon(Icons.Outlined.NotificationsActive, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            if (unpaidPeriods.isNotEmpty()) {
                                "Send Custom Reminder (${unpaidPeriods.size} unpaid mo)"
                            } else {
                                "Send Custom Reminder"
                            }
                        )
                    }
                }
            }
        }

        FeeLedgerPanel(
            dto = overview?.feeDto,
            ledgerFallback = overview?.monthlyLedger,
            canCorrect = true,
            onCorrect = { input -> vm?.correctStudentFee(selectedStudentId, input.scope, input.periods, input.effectiveFromPeriod, input.effectiveToPeriod, input.monthlyFeePaise, input.reason, selectedStudentRecord?.className, selectedStudentRecord?.section) },
            onApplyAdvance = { sourceId, allocations, reason -> vm?.applyAdvance(selectedStudentId, sourceId, allocations, reason) },
            onReverse = { submissionId, kind, amount, allocations, unallocated, reason -> vm?.reverseOrRefund(selectedStudentId, submissionId, kind, amount, allocations, unallocated, reason) },
        )
        if (invoices.isNotEmpty()) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("Invoices (${invoices.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    invoices.sortedByDescending { it.billingPeriod }.forEach { inv ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(formatPeriodLabel(inv.billingPeriod), style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                                Text(
                                    "Total ${formatPaiseInr(inv.totalPaise)} · Paid ${formatPaiseInr(inv.paidPaise)}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = SarthiColors.InkSubtle,
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    formatPaiseInr(inv.duePaise),
                                    style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.Navy,
                                )
                                FeeStatusPill(inv.status)
                            }
                        }
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            }
        }
        if (showReminderDialog && selectedStudentRecord != null) {
            CustomFeeReminderDialog(
                studentName = selectedStudentRecord.name,
                initialPhones = allGuardianPhones,
                initialEmail = selectedStudentRecord.guardianEmail.orEmpty(),
                outstandingPaise = summary?.outstandingPaise ?: openingBalancePaise,
                unpaidPeriods = unpaidPeriods,
                unknownFeePeriods = unknownFeePeriods,
                smsStatus = state.smsStatus,
                smsStatusError = state.smsStatusError,
                onLoadSmsStatus = { vm?.loadSmsStatus() },
                isSending = state.isBusy("fee_remind"),
                onDismiss = { showReminderDialog = false },
                onSend = { message, selectedPhones, selectedEmail, channels ->
                    vm?.sendFeeReminder(
                        studentId = selectedStudentId,
                        billingPeriods = emptyList(), // Server derives pending periods from authoritative ledger
                        message = message,
                        selectedPhones = selectedPhones,
                        selectedEmail = selectedEmail,
                        channels = channels,
                        onResponse = { resp ->
                            if (resp != null) {
                                lastReminderResponse = resp
                                showReminderDialog = false
                            }
                        },
                    )
                },
            )
        }
    }
}

@Composable
private fun CustomFeeReminderDialog(
    studentName: String,
    initialPhones: List<String>,
    initialEmail: String,
    outstandingPaise: Long,
    unpaidPeriods: List<String>,
    unknownFeePeriods: List<String> = emptyList(),
    smsStatus: SmsStatusDto? = null,
    smsStatusError: String? = null,
    onLoadSmsStatus: () -> Unit = {},
    isSending: Boolean,
    onDismiss: () -> Unit,
    onSend: (message: String, selectedPhones: List<String>, selectedEmail: String?, channels: List<String>) -> Unit,
) {
    LaunchedEffect(Unit) { onLoadSmsStatus() }
    var availablePhones by remember(initialPhones) { mutableStateOf(initialPhones) }
    var selectedPhones by remember(initialPhones) { mutableStateOf(initialPhones.toSet()) }
    var extraPhoneInput by remember { mutableStateOf("") }
    var extraPhoneError by remember { mutableStateOf<String?>(null) }

    var sendPortal by remember { mutableStateOf(true) }
    var sendSms by remember { mutableStateOf(initialPhones.isNotEmpty()) }
    var sendEmail by remember { mutableStateOf(initialEmail.isNotBlank()) }
    var emailInput by remember(initialEmail) { mutableStateOf(initialEmail) }

    val periodsSummary = remember(unpaidPeriods) {
        if (unpaidPeriods.isEmpty()) "pending balance"
        else unpaidPeriods.joinToString(", ") { formatPeriodLabel(it) }
    }
    var message by remember(studentName, outstandingPaise, periodsSummary) {
        mutableStateOf(
            "Fee reminder for $studentName: ${formatPaiseInr(outstandingPaise)} pending for $periodsSummary. Please pay via the Student Portal or contact the school office."
        )
    }

    val emailInvalid = sendEmail && (emailInput.isBlank() || !isValidEmailAddress(emailInput))
    val channels = remember(sendPortal, sendSms, sendEmail) {
        buildList {
            if (sendPortal) add("portal")
            if (sendSms) add("sms")
            if (sendEmail) add("email")
        }
    }

    AlertDialog(
        onDismissRequest = { if (!isSending) onDismiss() },
        title = { Text("Send Custom Fee Reminder", color = SarthiColors.Navy) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                unknownFeeBannerText(unknownFeePeriods, outstandingPaise, "reminder")
                    ?.let { banner -> InlineNoticeBanner(message = banner) }
                Text(
                    "Channels",
                    style = MaterialTheme.typography.labelLarge,
                    color = SarthiColors.Navy,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = sendPortal, onCheckedChange = { sendPortal = it })
                    Text("Portal Notification (in-app / push)", style = MaterialTheme.typography.bodySmall, color = SarthiColors.Ink)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = sendSms, onCheckedChange = { sendSms = it })
                    Text("SMS Reminder", style = MaterialTheme.typography.bodySmall, color = SarthiColors.Ink)
                }
                if (sendSms) {
                    InlineNoticeBanner(
                        message = smsStatusError?.let {
                            "Could not check SMS configuration: $it"
                        } ?: smsDiagnosticsLabel(smsStatus),
                        isSuccess = smsStatus?.configured == true,
                    )
                    availablePhones.forEach { ph ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(
                                checked = ph in selectedPhones,
                                onCheckedChange = { checked ->
                                    selectedPhones = if (checked) selectedPhones + ph else selectedPhones - ph
                                },
                            )
                            Text(ph, style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont), color = SarthiColors.Ink)
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        OutlinedTextField(
                            value = extraPhoneInput,
                            onValueChange = {
                                extraPhoneInput = it
                                extraPhoneError = null
                            },
                            label = { Text("Add extra phone") },
                            singleLine = true,
                            isError = extraPhoneError != null,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedButton(
                            onClick = {
                                val cleaned = extraPhoneInput.trim()
                                if (!isValidGuardianPhone(cleaned)) {
                                    extraPhoneError = "Enter 7–15 digits"
                                } else {
                                    val merged = normalizeGuardianPhones(
                                        availablePhones.firstOrNull().orEmpty(),
                                        availablePhones.drop(1) + cleaned,
                                    )
                                    availablePhones = merged
                                    selectedPhones = selectedPhones + cleaned
                                    extraPhoneInput = ""
                                    extraPhoneError = null
                                }
                            },
                        ) {
                            Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(2.dp))
                            Text("Add")
                        }
                    }
                    if (!extraPhoneError.isNullOrBlank()) {
                        Text(extraPhoneError!!, style = MaterialTheme.typography.labelSmall, color = SarthiColors.DangerText)
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(checked = sendEmail, onCheckedChange = { sendEmail = it })
                    Text("Email Reminder", style = MaterialTheme.typography.bodySmall, color = SarthiColors.Ink)
                }
                if (sendEmail) {
                    OutlinedTextField(
                        value = emailInput,
                        onValueChange = { emailInput = it.trim() },
                        label = { Text("Guardian Email") },
                        singleLine = true,
                        isError = emailInvalid,
                        supportingText = if (emailInvalid) {
                            { Text("Enter a valid email address.", color = SarthiColors.DangerText) }
                        } else null,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                OutlinedTextField(
                    value = message,
                    onValueChange = { message = it },
                    label = { Text("Reminder Message") },
                    minLines = 3,
                    maxLines = 5,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onSend(
                        message.trim(),
                        if (sendSms) selectedPhones.toList() else emptyList(),
                        if (sendEmail) emailInput.trim().ifBlank { null } else null,
                        channels,
                    )
                },
                enabled = !isSending && channels.isNotEmpty() && !emailInvalid && message.isNotBlank() &&
                    (!sendSms || selectedPhones.isNotEmpty() || sendPortal || sendEmail),
                colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy),
            ) {
                if (isSending) {
                    CircularProgressIndicator(strokeWidth = 2.dp, color = Color.White, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Sending...")
                } else {
                    Text("Send Reminder")
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !isSending) {
                Text("Cancel", color = SarthiColors.Navy)
            }
        },
    )
}

@Composable
fun AdminVerificationQueueTab(
    state: SarthiUiState,
    canWrite: Boolean,
    vm: SarthiViewModel?,
) {
    var statusFilter by remember { mutableStateOf("pending_verification") }
    LaunchedEffect(statusFilter) {
        vm?.loadAdminFeeSubmissions(statusFilter)
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!state.adminFeeError.isNullOrBlank()) {
            InlineNoticeBanner(state.adminFeeError, isError = true)
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                items(listOf("pending_verification", "verified", "rejected", "all")) { st ->
                    FilterChip(
                        selected = statusFilter == st,
                        onClick = { statusFilter = st },
                        label = {
                            Text(
                                when (st) {
                                    "pending_verification" -> "Pending"
                                    "all" -> "All"
                                    else -> st.replaceFirstChar { it.uppercase(Locale.US) }
                                }
                            )
                        },
                    )
                }
            }
            TextButton(onClick = { vm?.loadAdminFeeSubmissions(statusFilter) }) {
                Icon(Icons.Outlined.Refresh, contentDescription = "Refresh", modifier = Modifier.size(16.dp))
            }
        }

        if (state.adminFeeSubmissions.isEmpty()) {
            EmptyStateCard(
                icon = Icons.Outlined.CheckCircle,
                title = "Queue Empty",
                message = "No payment submissions match this filter.",
            )
        } else {
            state.adminFeeSubmissions.forEach { sub ->
                VerificationQueueCard(
                    sub = sub,
                    state = state,
                    canWrite = canWrite,
                    vm = vm,
                )
            }
        }
    }
}

@Composable
private fun VerificationQueueCard(
    sub: FeePaymentSubmissionDto,
    state: SarthiUiState,
    canWrite: Boolean,
    vm: SarthiViewModel?,
) {
    var proofUrl by remember(sub.id, sub.proofDownloadUrl, sub.proofStorageKey) {
        mutableStateOf(sub.proofDownloadUrl.takeIf { it.isNotBlank() })
    }
    var verifiedAmountText by remember(sub.id) {
        val rs = sub.claimedAmountPaise / 100L
        val ps = sub.claimedAmountPaise % 100L
        mutableStateOf(if (ps == 0L) rs.toString() else "$rs.${ps.toString().padStart(2, '0')}")
    }
    var rejectReason by remember(sub.id) { mutableStateOf("") }
    var showRejectField by remember(sub.id) { mutableStateOf(false) }
    var allocationText by remember(sub.id) {
        mutableStateOf(sub.requestedAllocations.associate { alloc ->
            val rs = alloc.amountPaise / 100L; val ps = alloc.amountPaise % 100L
            alloc.period to if (ps == 0L) rs.toString() else "$rs.${ps.toString().padStart(2, '0')}"
        })
    }
    var allowAdvanceOnly by remember(sub.id) { mutableStateOf(false) }

    LaunchedEffect(sub.proofStorageKey) {
        if (proofUrl.isNullOrBlank() && sub.proofStorageKey.isNotBlank() && vm != null) {
            proofUrl = vm.presignDownloadUrl(sub.proofStorageKey).getOrNull()
        }
    }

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
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        sub.studentName.ifBlank { sub.studentId },
                        style = MaterialTheme.typography.titleSmall,
                        color = SarthiColors.Navy,
                    )
                    Text(
                        "${sub.className} · UTR: ${sub.utrRef} · ${sub.paymentDate}",
                        style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                        color = SarthiColors.InkSubtle,
                    )
                    Text(
                        "Periods: ${sub.billingPeriods.joinToString(", ") { formatPeriodLabel(it) }}",
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.InkMuted,
                    )
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(
                        formatPaiseInr(sub.claimedAmountPaise),
                        style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                        color = SarthiColors.Navy,
                    )
                    FeeStatusPill(sub.status)
                }
            }

            if (!proofUrl.isNullOrBlank()) {
                SmartSchoolImage(
                    url = proofUrl,
                    contentDescription = "Payment proof screenshot",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(190.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(SarthiColors.SurfaceSubtle),
                ) {
                    Box(
                        modifier = Modifier.fillMaxWidth().height(190.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            "Payment proof preview unavailable",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                    }
                }
            }

            if (!sub.remarks.isBlank()) {
                Text("Remarks: ${sub.remarks}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
            }

            if (!sub.rejectionReason.isNullOrBlank()) {
                Text("Rejected: ${sub.rejectionReason}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.DangerText)
            }

            if (canWrite && sub.status == "pending_verification") {
                Text("Exact allocation per month (₹); remainder stays unallocated advance", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                sub.billingPeriods.forEach { period ->
                    OutlinedTextField(
                        value = allocationText[period].orEmpty(),
                        onValueChange = { allocationText = allocationText + (period to it) },
                        label = { Text("${formatPeriodLabel(period)} ($period) ₹") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Checkbox(checked = allowAdvanceOnly, onCheckedChange = { allowAdvanceOnly = it })
                    Text("Advance only / excess unallocated", style = MaterialTheme.typography.bodySmall)
                }
                SarthiNumericField(
                    value = verifiedAmountText,
                    onValueChange = { verifiedAmountText = it },
                    label = "Verified Amount Received (₹)",
                    decimal = true,
                    minValue = 0.0,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (showRejectField) {
                    OutlinedTextField(
                        value = rejectReason,
                        onValueChange = { rejectReason = it },
                        label = { Text("Rejection Reason *") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            val paise = rupeesTextToPaise(verifiedAmountText) ?: return@Button
                            if (paise > 0L) {
                                vm?.verifyFeeSubmission(sub.id, paise, allocationsFromText(allocationText).orEmpty(), allowAdvanceOnly)
                            }
                        },
                        enabled = !state.isBusy("fee_verify_${sub.id}"),
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.SuccessText),
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                    ) {
                        Text("Verify / Receive", maxLines = 1, softWrap = false)
                    }
                    OutlinedButton(
                        onClick = {
                            if (!showRejectField) {
                                showRejectField = true
                            } else if (rejectReason.isNotBlank()) {
                                vm?.rejectFeeSubmission(sub.id, rejectReason)
                            }
                        },
                        enabled = !state.isBusy("fee_reject_${sub.id}"),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(if (showRejectField) "Confirm Reject" else "Reject", color = SarthiColors.DangerText, maxLines = 1, softWrap = false)
                    }
                }
            }
        }
    }
}

@Composable
fun AdminOffersManagerTab(
    state: SarthiUiState,
    canWrite: Boolean,
    vm: SarthiViewModel?,
) {
    var code by remember { mutableStateOf("") }
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var offerType by remember { mutableStateOf("fixed") }
    var scope by remember { mutableStateOf("global") }
    var isPublic by remember { mutableStateOf(true) }
    var classNamesCsv by remember { mutableStateOf("") }
    var amountOrBpsText by remember { mutableStateOf("") }
    var minMonthsText by remember { mutableStateOf("1") }
    var expiryDate by remember { mutableStateOf("") }
    var startDate by remember { mutableStateOf("") }
    var maxRedemptionsText by remember { mutableStateOf("") }
    var studentIdsCsv by remember { mutableStateOf("") }
    var bundleMonthsText by remember { mutableStateOf("3") }
    var applicablePeriodsCsv by remember { mutableStateOf("") }
    var editingOfferId by remember { mutableStateOf<String?>(null) }
    var confirmDeleteOfferId by remember { mutableStateOf<String?>(null) }
    var formError by remember { mutableStateOf<String?>(null) }

    fun resetOfferForm() {
        editingOfferId = null
        code = ""; title = ""; description = ""; amountOrBpsText = ""
        expiryDate = ""; startDate = ""; maxRedemptionsText = ""
        studentIdsCsv = ""; classNamesCsv = ""; applicablePeriodsCsv = ""
        minMonthsText = "1"; bundleMonthsText = "3"
        offerType = "fixed"; scope = "global"; isPublic = true; formError = null
    }

    LaunchedEffect(Unit) {
        vm?.loadAdminBillingData()
    }

    val codeRegex = remember { Regex("""^[A-Z0-9_-]{1,40}$""") }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!state.adminFeeError.isNullOrBlank()) {
            InlineNoticeBanner(state.adminFeeError, isError = true)
        }
        if (canWrite) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(if (editingOfferId == null) "Create Offer / Bundle" else "Edit Offer / Bundle", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    OutlinedTextField(
                        value = code,
                        onValueChange = {
                            code = it.uppercase(Locale.US).replace(Regex("[^A-Z0-9_-]"), "").take(40)
                            formError = null
                        },
                        label = { Text("Offer Code * (e.g. EARLY2027)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = title,
                        onValueChange = {
                            title = it
                            formError = null
                        },
                        label = { Text("Offer Title *") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = description,
                        onValueChange = { description = it },
                        label = { Text("Description") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(listOf("fixed", "percentage", "bundle", "advance")) { t ->
                            FilterChip(selected = offerType == t, onClick = { offerType = t }, label = { Text(t.uppercase(Locale.US)) })
                        }
                    }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(listOf("global", "class", "student")) { s ->
                            FilterChip(
                                selected = scope == s,
                                onClick = {
                                    scope = s
                                    if (s == "student") isPublic = false
                                },
                                label = { Text("Scope: $s") },
                            )
                        }
                    }
                    if (scope == "class") {
                        OutlinedTextField(
                            value = classNamesCsv,
                            onValueChange = { classNamesCsv = it },
                            label = { Text("Target Classes (comma-separated)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    if (scope == "student") {
                        OutlinedTextField(
                            value = studentIdsCsv,
                            onValueChange = { studentIdsCsv = it },
                            label = { Text("Target Student IDs (comma-separated)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SarthiNumericField(
                            value = amountOrBpsText,
                            onValueChange = { amountOrBpsText = it },
                            label = when (offerType) {
                                "percentage" -> "Discount (%)"
                                "bundle" -> "Bundle Total (₹)"
                                else -> "Discount (₹)"
                            },
                            decimal = true,
                            minValue = 0.0,
                            maxValue = if (offerType == "percentage") 100.0 else null,
                            modifier = Modifier.weight(1f),
                        )
                        SarthiNumericField(
                            value = minMonthsText,
                            onValueChange = { minMonthsText = it },
                            label = "Min Months",
                            minValue = 1.0,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    SarthiDateField(
                        value = expiryDate,
                        onValueChange = {
                            expiryDate = it
                            formError = null
                        },
                        label = "Expiry Date *",
                        required = true,
                        minDate = startDate.trim().takeIf { isValidIsoDateOrBlank(it) && it.isNotBlank() },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    SarthiDateField(
                        value = startDate,
                        onValueChange = { startDate = it; formError = null },
                        label = "Start Date (optional)",
                        maxDate = expiryDate.trim().takeIf { isValidIsoDateOrBlank(it) && it.isNotBlank() },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    SarthiNumericField(
                        value = maxRedemptionsText,
                        onValueChange = { maxRedemptionsText = it },
                        label = "Max Redemptions (optional)",
                        minValue = 1.0,
                        supportingText = "Leave blank for unlimited redemptions.",
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (offerType == "bundle") {
                        SarthiNumericField(
                            value = bundleMonthsText,
                            onValueChange = { bundleMonthsText = it },
                            label = "Bundle Months",
                            minValue = 1.0,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    OutlinedTextField(
                        value = applicablePeriodsCsv,
                        onValueChange = { applicablePeriodsCsv = it },
                        label = { Text("Applicable Periods (YYYY-MM, comma-separated, optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            if (scope == "student") "Public Website (disabled for student-scoped offers)"
                            else "Visible on Public Website",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.Ink,
                        )
                        Switch(
                            checked = if (scope == "student") false else isPublic,
                            enabled = scope != "student",
                            onCheckedChange = { isPublic = it },
                        )
                    }
                    if (!formError.isNullOrBlank()) {
                        InlineNoticeBanner(formError.orEmpty(), isError = true)
                    }
                    Button(
                        onClick = {
                            val cleanCode = code.trim().uppercase(Locale.US)
                            val cleanExpiry = expiryDate.trim()
                            when {
                                !codeRegex.matches(cleanCode) -> {
                                    formError = "Offer code is required (1–40 uppercase letters, digits, _ or -)."
                                    return@Button
                                }
                                title.isBlank() -> {
                                    formError = "Offer title is required."
                                    return@Button
                                }
                                cleanExpiry.isBlank() || !isValidIsoDateOrBlank(cleanExpiry) -> {
                                    formError = "Expiry date must be a real date in YYYY-MM-DD format."
                                    return@Button
                                }
                                !isValidIsoDateOrBlank(startDate.trim()) -> {
                                    formError = "Start date must be a real date in YYYY-MM-DD format."
                                    return@Button
                                }
                                startDate.isNotBlank() && startDate.trim() > cleanExpiry -> {
                                    formError = "Start date cannot be after the expiry date."
                                    return@Button
                                }
                                rupeesTextToPaise(amountOrBpsText) == null -> {
                                    formError = "Enter the discount / bundle amount (blank is not treated as 0)."
                                    return@Button
                                }
                                minMonthsText.parseOptionalInt() == null || minMonthsText.parseOptionalInt()!! < 1 -> {
                                    formError = "Min Months must be at least 1."
                                    return@Button
                                }
                                offerType == "bundle" &&
                                    (bundleMonthsText.parseOptionalInt() == null || bundleMonthsText.parseOptionalInt()!! < 1) -> {
                                    formError = "Bundle Months must be at least 1."
                                    return@Button
                                }
                                scope == "class" && classNamesCsv.isBlank() -> {
                                    formError = "Enter at least one target class."
                                    return@Button
                                }
                                scope == "student" && studentIdsCsv.isBlank() -> {
                                    formError = "Enter at least one target student ID."
                                    return@Button
                                }
                            }
                            formError = null
                            val minM = minMonthsText.parseOptionalInt()!!.coerceAtLeast(1)
                            val discountPaise = if (offerType == "fixed" || offerType == "advance") {
                                rupeesTextToPaise(amountOrBpsText) ?: 0L
                            } else 0L
                            val discountBps = if (offerType == "percentage") {
                                (rupeesTextToPaise(amountOrBpsText) ?: 0L).toInt()
                            } else 0
                            val bundleTotal = if (offerType == "bundle") rupeesTextToPaise(amountOrBpsText) else null
                            val bundleMonthsVal = if (offerType == "bundle") bundleMonthsText.parseOptionalInt()!!.coerceAtLeast(1) else null
                            val targets = classNamesCsv.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                            val studentTargets = studentIdsCsv.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                            val periods = applicablePeriodsCsv.split(',').map { it.trim() }.filter { it.isNotEmpty() }
                            val effectivePublic = if (scope == "student") false else isPublic
                            vm?.saveFeeOffer(
                                offer = FeeOfferDto(
                                    id = editingOfferId.orEmpty(),
                                    schoolId = state.envConfig.schoolId,
                                    code = cleanCode,
                                    title = title.trim(),
                                    description = description.trim(),
                                    offerType = offerType,
                                    scope = scope,
                                    isPublic = effectivePublic,
                                    targetClassNames = if (scope == "class") targets else emptyList(),
                                    targetStudentIds = if (scope == "student") studentTargets else emptyList(),
                                    discountPaise = discountPaise,
                                    discountBps = discountBps,
                                    bundleMonths = bundleMonthsVal,
                                    bundleTotalPaise = bundleTotal,
                                    applicablePeriods = periods,
                                    minMonths = minM,
                                    startDate = startDate.trim().ifBlank { null },
                                    expiryDate = cleanExpiry,
                                    maxRedemptions = maxRedemptionsText.parseOptionalInt()?.takeIf { it >= 1 },
                                    isActive = true,
                                ),
                                isEdit = editingOfferId != null,
                            ) { ok ->
                                if (ok) resetOfferForm()
                            }
                        },
                        enabled = !state.isBusy("fee_offer_save"),
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(if (editingOfferId == null) "Save Offer" else "Update Offer")
                    }
                }
            }
        }

        if (state.adminFeeOffers.isEmpty()) {
            EmptyStateCard(
                icon = Icons.Outlined.LocalOffer,
                title = "No Offers Created",
                message = "Create class-specific, bundle, or advance-payment fee offers here.",
            )
        } else {
            state.adminFeeOffers.forEach { offer ->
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
                            Text(offer.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                            Text(
                                buildString {
                                    if (offer.code.isNotBlank()) append("${offer.code} · ")
                                    append("${offer.offerType.uppercase(Locale.US)} · ${offer.scope} · ${if (offer.isPublic) "Public" else "Private"}")
                                    if (!offer.expiryDate.isNullOrBlank()) append(" · Exp ${offer.expiryDate}")
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InkSubtle,
                            )
                        }
                        Column(horizontalAlignment = Alignment.End) {
                            StatusPill(
                                FeeOfferBadgeText(offer),
                                SarthiColors.GoldSoft,
                                SarthiColors.GoldDark,
                            )
                            if (canWrite) {
                                TextButton(onClick = {
                                    vm?.saveFeeOffer(offer.copy(isActive = !offer.isActive), isEdit = true)
                                }) {
                                    Text(if (offer.isActive) "Disable" else "Enable", maxLines = 1, softWrap = false)
                                }
                                TextButton(onClick = {
                                    editingOfferId = offer.id
                                    code = offer.code
                                    title = offer.title
                                    description = offer.description
                                    offerType = offer.offerType
                                    scope = offer.scope
                                    isPublic = offer.isPublic
                                    classNamesCsv = offer.targetClassNames.joinToString(", ")
                                    studentIdsCsv = offer.targetStudentIds.joinToString(", ")
                                    amountOrBpsText = when (offer.offerType) {
                                        "percentage" -> (offer.discountBps / 100.0).toString().trimEnd('0').trimEnd('.')
                                        "bundle" -> ((offer.bundleTotalPaise ?: 0L) / 100.0).toString().trimEnd('0').trimEnd('.')
                                        else -> (offer.discountPaise / 100.0).toString().trimEnd('0').trimEnd('.')
                                    }
                                    minMonthsText = offer.minMonths.coerceAtLeast(1).toString()
                                    bundleMonthsText = (offer.bundleMonths ?: 3).toString()
                                    applicablePeriodsCsv = offer.applicablePeriods.joinToString(", ")
                                    startDate = offer.startDate.orEmpty()
                                    expiryDate = offer.expiryDate.orEmpty()
                                    maxRedemptionsText = offer.maxRedemptions?.toString().orEmpty()
                                    formError = null
                                }) {
                                    Text("Edit", maxLines = 1, softWrap = false)
                                }
                                if (confirmDeleteOfferId == offer.id) {
                                    TextButton(
                                        onClick = {
                                            confirmDeleteOfferId = null
                                            vm?.deleteFeeOffer(offer)
                                        },
                                        enabled = !state.isBusy("fee_offer_delete_${offer.id}"),
                                    ) { Text("Confirm Delete", maxLines = 1, softWrap = false) }
                                    TextButton(onClick = { confirmDeleteOfferId = null }) { Text("Cancel") }
                                } else {
                                    TextButton(onClick = { confirmDeleteOfferId = offer.id }) {
                                        Text("Delete", maxLines = 1, softWrap = false)
                                    }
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
fun AdminQrAndMonthlyRunTab(
    state: SarthiUiState,
    canWrite: Boolean,
    vm: SarthiViewModel?,
) {
    val existing = state.adminBillingSettings
    var upiId by remember(existing.upiId) { mutableStateOf(existing.upiId) }
    var payeeName by remember(existing.payeeName) { mutableStateOf(existing.payeeName) }
    var qrKey by remember(existing.qrStorageKey) { mutableStateOf(existing.qrStorageKey) }
    var qrUrl by remember(existing.qrImageUrl) { mutableStateOf(existing.qrImageUrl) }
    var instructions by remember(existing.paymentInstructions) { mutableStateOf(existing.paymentInstructions) }
    var dueDayText by remember(existing.dueDayOfMonth) { mutableStateOf(existing.dueDayOfMonth.toString()) }
    var billingPeriod by remember {
        mutableStateOf(SimpleDateFormat("yyyy-MM", Locale.US).format(Date()))
    }

    LaunchedEffect(Unit) {
        vm?.loadAdminBillingData()
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!state.adminFeeError.isNullOrBlank()) {
            InlineNoticeBanner(state.adminFeeError, isError = true)
        }
        // School QR & UPI Config
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(Icons.Outlined.QrCode2, contentDescription = null, tint = SarthiColors.Navy, modifier = Modifier.size(18.dp))
                    Text("School QR & UPI Settings", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                }
                UnifiedFileUploaderBar(
                    label = "Payment QR Image",
                    folder = "payment-qr",
                    enabled = canWrite,
                    allowDocuments = false,
                    allowCrop = false,
                    currentUrl = qrUrl.takeIf { it.isNotBlank() },
                    currentName = qrKey.takeIf { it.isNotBlank() },
                    onUploadBytes = { fileName, contentType, bytes, width, height, magicHex ->
                        vm?.uploadMediaToR2("payment-qr", fileName, contentType, bytes, width, height, magicHex)
                            ?: Result.failure(IllegalStateException("Uploader unavailable."))
                    },
                    onUploaded = { res ->
                        qrKey = res.key
                        qrUrl = res.url
                    },
                    onRemove = {
                        qrKey = ""
                        qrUrl = ""
                    },
                )
                OutlinedTextField(
                    value = upiId,
                    onValueChange = { upiId = it.trim() },
                    label = { Text("UPI ID (e.g. school@upi)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = payeeName,
                    onValueChange = { payeeName = it },
                    label = { Text("Payee / Account Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                SarthiNumericField(
                    value = dueDayText,
                    onValueChange = { dueDayText = it },
                    label = "Monthly Due Day (1–28)",
                    required = true,
                    minValue = 1.0,
                    maxValue = 28.0,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = instructions,
                    onValueChange = { instructions = it },
                    label = { Text("Parent Payment Instructions") },
                    modifier = Modifier.fillMaxWidth(),
                )
                if (canWrite) {
                    Button(
                        onClick = {
                            vm?.saveBillingSettings(
                                BillingSettingsDto(
                                    schoolId = state.envConfig.schoolId,
                                    upiId = upiId,
                                    payeeName = payeeName,
                                    qrStorageKey = qrKey,
                                    qrImageUrl = qrUrl,
                                    dueDayOfMonth = dueDayText.parseOptionalInt()?.coerceIn(1, 28) ?: existing.dueDayOfMonth,
                                    paymentInstructions = instructions,
                                )
                            )
                        },
                        enabled = !state.isBusy("billing_settings_save") &&
                            (dueDayText.parseOptionalInt()?.let { it in 1..28 } == true),
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(if (state.isBusy("billing_settings_save")) "Saving..." else "Save QR & UPI Settings")
                    }
                }
            }
        }

        // Monthly Billing Run Trigger
        if (canWrite) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text("Monthly Billing Run", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    OutlinedTextField(
                        value = billingPeriod,
                        onValueChange = { billingPeriod = it.trim() },
                        label = { Text("Billing Period (YYYY-MM)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = { vm?.triggerMonthlyBilling(billingPeriod, dryRun = true) },
                            enabled = !state.isBusy("monthly_billing_run"),
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Dry Run")
                        }
                        Button(
                            onClick = { vm?.triggerMonthlyBilling(billingPeriod, dryRun = false) },
                            enabled = !state.isBusy("monthly_billing_run"),
                            colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy),
                            modifier = Modifier.weight(1f),
                        ) {
                            Text("Generate Now")
                        }
                    }
                    state.lastMonthlyBillingResult?.let { res ->
                        Surface(
                            color = SarthiColors.InfoBg,
                            shape = RoundedCornerShape(8.dp),
                        ) {
                            Text(
                                "${if (res.dryRun) "[DRY RUN] " else ""}Period ${res.period}: created ${res.createdCount}, skipped ${res.skippedCount}, total ${formatPaiseInr(res.totalAmountPaise)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = SarthiColors.InfoText,
                                modifier = Modifier.fillMaxWidth().padding(10.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}
