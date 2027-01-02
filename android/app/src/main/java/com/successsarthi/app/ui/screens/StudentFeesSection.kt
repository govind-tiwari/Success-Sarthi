package com.successsarthi.app.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.LocalOffer
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Refresh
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.successsarthi.app.data.model.FeeBill
import com.successsarthi.app.data.model.FeeInvoiceDto
import com.successsarthi.app.data.model.FeeOfferDto
import com.successsarthi.app.data.model.FeePaymentSubmissionDto
import com.successsarthi.app.data.model.FeePaymentSubmissionRequest
import com.successsarthi.app.data.model.FeeReceiptDto
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.data.model.formatBpsPercent
import com.successsarthi.app.data.model.formatPaiseInr
import com.successsarthi.app.data.model.formatPeriodLabel
import com.successsarthi.app.data.model.rupeesTextToPaise
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.KpiCard
import com.successsarthi.app.ui.components.SarthiDateField
import com.successsarthi.app.ui.components.SarthiNumericField
import com.successsarthi.app.ui.components.isValidIsoDateOrBlank
import com.successsarthi.app.ui.components.SmartSchoolImage
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.UnifiedFileUploaderBar
import com.successsarthi.app.ui.components.UploadedMediaResult
import com.successsarthi.app.ui.components.formatInr
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.state.SarthiViewModel
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID

/**
 * Generates the next N upcoming YYYY-MM billing periods starting from the current month.
 */
private fun upcomingPeriods(count: Int = 6): List<String> {
    val cal = Calendar.getInstance()
    val fmt = SimpleDateFormat("yyyy-MM", Locale.US)
    return (0 until count).map { offset ->
        val c = cal.clone() as Calendar
        c.add(Calendar.MONTH, offset)
        fmt.format(c.time)
    }
}

private fun todayIsoDate(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

@Composable
internal fun FeeOfferBadgeText(offer: FeeOfferDto): String {
    return when (offer.offerType.lowercase(Locale.US)) {
        "percentage" -> "${formatBpsPercent(offer.discountBps)} OFF"
        "bundle" -> {
            val total = offer.bundleTotalPaise?.let { formatPaiseInr(it) } ?: "Bundle"
            val months = offer.bundleMonths ?: offer.minMonths
            "$months Mo for $total"
        }
        "advance" -> if (offer.discountBps > 0) {
            "Advance ${formatBpsPercent(offer.discountBps)} OFF"
        } else {
            "Advance Save ${formatPaiseInr(offer.discountPaise)}"
        }
        else -> "Save ${formatPaiseInr(offer.discountPaise)}"
    }
}

@Composable
internal fun FeeStatusPill(status: String) {
    val (label, bg, fg) = when (status.lowercase(Locale.US)) {
        "paid", "verified" -> Triple(
            status.replaceFirstChar { it.uppercase(Locale.US) },
            SarthiColors.SuccessBg,
            SarthiColors.SuccessText,
        )
        "pending_verification" -> Triple(
            "Pending Verification",
            SarthiColors.WarningBg,
            SarthiColors.WarningText,
        )
        "partial" -> Triple(
            "Partial",
            SarthiColors.InfoBg,
            SarthiColors.InfoText,
        )
        "rejected", "cancelled" -> Triple(
            status.replaceFirstChar { it.uppercase(Locale.US) },
            SarthiColors.DangerBg,
            SarthiColors.DangerText,
        )
        "waived" -> Triple(
            "Waived",
            SarthiColors.SurfaceSubtle,
            SarthiColors.InkMuted,
        )
        else -> Triple(
            "Unpaid",
            SarthiColors.WarningBg,
            SarthiColors.WarningText,
        )
    }
    StatusPill(label, bg, fg)
}

@OptIn(ExperimentalLayoutApi::class)
fun LazyListScope.studentFeesTabItems(
    state: SarthiUiState,
    student: StudentRecord,
    sortedBills: List<FeeBill>,
    totalPaidLegacy: Double,
    vm: SarthiViewModel?,
) {
    item(key = "student_fees_dashboard") {
        StudentFeesDashboardCard(
            state = state,
            student = student,
            sortedBills = sortedBills,
            totalPaidLegacy = totalPaidLegacy,
            vm = vm,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StudentFeesDashboardCard(
    state: SarthiUiState,
    student: StudentRecord,
    sortedBills: List<FeeBill>,
    totalPaidLegacy: Double,
    vm: SarthiViewModel?,
) {
    val context = LocalContext.current
    val overview = state.studentFeeOverview
    val summary = overview?.summary
    val invoices = overview?.invoices.orEmpty()
    val submissions = overview?.submissions.orEmpty()
    val receipts = overview?.receipts.orEmpty()
    val offers = overview?.offers.orEmpty()
    val billingSettings = overview?.settings

    val unpaidInvoices = remember(invoices) {
        invoices.filter { it.status == "unpaid" || it.status == "partial" }
            .sortedBy { it.billingPeriod }
    }
    val advancePeriods = remember(invoices) {
        val existing = invoices.map { it.billingPeriod }.toSet()
        upcomingPeriods(6).filter { it !in existing }
    }

    var selectedPeriods by remember { mutableStateOf<List<String>>(emptyList()) }
    var allocationText by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var selectedOfferId by remember { mutableStateOf<String?>(null) }
    var isAdvanceMode by remember { mutableStateOf(false) }

    // Payment proof submission form state
    var utrRef by remember { mutableStateOf("") }
    var paymentDate by remember { mutableStateOf(todayIsoDate()) }
    var amountInput by remember { mutableStateOf("") }
    var paymentMode by remember { mutableStateOf("upi") }
    var remarks by remember { mutableStateOf("") }
    var uploadedProof by remember { mutableStateOf<UploadedMediaResult?>(null) }
    var submitError by remember { mutableStateOf<String?>(null) }
    var receiptDialogOpen by remember { mutableStateOf(false) }
    var qrPreviewUrl by remember { mutableStateOf<String?>(null) }
    var draftIdempotencyKey by remember(student.id) {
        mutableStateOf("android_${student.id}_${UUID.randomUUID()}")
    }

    LaunchedEffect(student.id) {
        vm?.loadStudentFeeOverview()
    }

    // Resolve signed download URL if QR uses a private storage key
    LaunchedEffect(billingSettings?.qrImageUrl, billingSettings?.qrStorageKey) {
        val directUrl = billingSettings?.qrImageUrl?.takeIf { it.isNotBlank() }
        val storageKey = billingSettings?.qrStorageKey?.takeIf { it.isNotBlank() }
        qrPreviewUrl = when {
            directUrl != null -> directUrl
            storageKey != null && vm != null -> vm.presignDownloadUrl(storageKey).getOrNull()
            else -> null
        }
    }

    // No auto-selection: payer explicitly chooses months and exact amounts.

    // Recompute quote whenever selected periods or offer changes
    LaunchedEffect(selectedPeriods, selectedOfferId, student.id, student.className) {
        if (selectedPeriods.isNotEmpty()) {
            vm?.calculateFeeQuote(
                billingPeriods = selectedPeriods.sorted(),
                offerId = selectedOfferId,
                studentId = student.id,
                className = student.className,
            )
        } else {
            vm?.clearActiveFeeQuote()
        }
    }

    val quote = state.activeFeeQuote
    LaunchedEffect(quote?.payablePaise) {
        val payable = quote?.payablePaise ?: 0L
        if (payable > 0L) {
            val rupees = payable / 100L
            val paise = payable % 100L
            amountInput = if (paise == 0L) rupees.toString() else "$rupees.${paise.toString().padStart(2, '0')}"
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // Header + Refresh
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "Fee Dashboard",
                style = MaterialTheme.typography.titleMedium,
                color = SarthiColors.Navy,
            )
            TextButton(
                onClick = { vm?.loadStudentFeeOverview() },
                enabled = !state.studentFeeLoading,
            ) {
                Icon(
                    Icons.Outlined.Refresh,
                    contentDescription = "Refresh fees",
                    modifier = Modifier.size(16.dp),
                )
                Spacer(modifier = Modifier.width(4.dp))
                Text(if (state.studentFeeLoading) "Refreshing..." else "Refresh")
            }
        }

        if (!state.studentFeeError.isNullOrBlank()) {
            Surface(
                color = SarthiColors.DangerBg,
                shape = MaterialTheme.shapes.small,
                border = BorderStroke(1.dp, SarthiColors.DangerText.copy(alpha = 0.25f)),
            ) {
                Text(
                    state.studentFeeError,
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.DangerText,
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                )
            }
        }

        // KPIs (integer paise when backend overview loaded, fallback to legacy rupees)
        if (summary != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard(
                    label = "Outstanding Due",
                    value = formatPaiseInr(summary.outstandingPaise),
                    accent = if (summary.outstandingPaise > 0L) SarthiColors.GoldDark else SarthiColors.SuccessText,
                    modifier = Modifier.weight(1f),
                )
                KpiCard(
                    label = "Verified Paid",
                    value = formatPaiseInr(summary.totalVerifiedPaise),
                    accent = SarthiColors.SuccessText,
                    modifier = Modifier.weight(1f),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard(
                    label = "Pending Verify",
                    value = formatPaiseInr(summary.pendingVerificationPaise),
                    accent = if (summary.pendingVerificationPaise > 0L) SarthiColors.WarningText else SarthiColors.InkSubtle,
                    modifier = Modifier.weight(1f),
                )
                KpiCard(
                    label = "Advance Credit",
                    value = formatPaiseInr(summary.advanceBalancePaise),
                    accent = if (summary.advanceBalancePaise > 0L) SarthiColors.InfoText else SarthiColors.InkSubtle,
                    modifier = Modifier.weight(1f),
                )
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                KpiCard(
                    label = "Total Paid",
                    value = formatInr(totalPaidLegacy),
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

        // Admission & Fee Structure card (monthly + lump-sum/opening balance)
        val enrollment = overview?.enrollment
        val resolvedAdmissionType = (enrollment?.admissionType ?: overview?.admissionType ?: student.admissionType)
        val resolvedJoiningDate = enrollment?.joiningDate?.takeIf { it.isNotBlank() }
            ?: overview?.joiningDate?.takeIf { it.isNotBlank() }
            ?: student.joiningDate?.takeIf { it.isNotBlank() }
            ?: enrollment?.enrollmentDate?.takeIf { it.isNotBlank() }
        val resolvedPendingFrom = enrollment?.pendingFromMonth?.takeIf { it.isNotBlank() }
            ?: overview?.pendingFromMonth?.takeIf { it.isNotBlank() }
            ?: student.pendingFromMonth?.takeIf { it.isNotBlank() }
            ?: enrollment?.startPeriod?.takeIf { it.isNotBlank() }
        val resolvedMonthlyPaise = enrollment?.monthlyFeePaise?.takeIf { it > 0L }
            ?: overview?.monthlyFeePaise?.takeIf { it > 0L }
            ?: summary?.monthlyFeePaise?.takeIf { it > 0L }
            ?: 0L
        val resolvedOpeningPaise = enrollment?.openingBalancePaise?.takeIf { it > 0L }
            ?: overview?.openingBalancePaise?.takeIf { it > 0L }
            ?: summary?.openingBalancePaise?.takeIf { it > 0L }
            ?: student.openingBalancePaise.takeIf { it > 0L }
            ?: 0L
        if (!resolvedJoiningDate.isNullOrBlank() || !resolvedPendingFrom.isNullOrBlank() || resolvedMonthlyPaise > 0L || resolvedOpeningPaise > 0L) {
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
                        Text("Admission & Fee Structure", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                        StatusPill(
                            if (resolvedAdmissionType.equals("old", ignoreCase = true)) "Old Student" else "New Student",
                            if (resolvedAdmissionType.equals("old", ignoreCase = true)) SarthiColors.WarningBg else SarthiColors.InfoBg,
                            if (resolvedAdmissionType.equals("old", ignoreCase = true)) SarthiColors.WarningText else SarthiColors.InfoText,
                        )
                    }
                    if (!resolvedJoiningDate.isNullOrBlank()) {
                        ReceiptRow("Joining Date", resolvedJoiningDate)
                    }
                    if (!resolvedPendingFrom.isNullOrBlank()) {
                        ReceiptRow("Pending From", formatPeriodLabel(resolvedPendingFrom))
                    }
                    if (resolvedMonthlyPaise > 0L) {
                        ReceiptRow("Monthly Fee", formatPaiseInr(resolvedMonthlyPaise))
                    }
                    if (resolvedOpeningPaise > 0L) {
                        ReceiptRow("Lump-Sum / Opening Balance", formatPaiseInr(resolvedOpeningPaise))
                    }
                    if ((summary?.monthlyDuePaise ?: 0L) > 0L) {
                        ReceiptRow("Monthly Due", formatPaiseInr(summary!!.monthlyDuePaise))
                    }
                    if ((summary?.lumpSumDuePaise ?: 0L) > 0L) {
                        ReceiptRow("Lump-Sum Due", formatPaiseInr(summary!!.lumpSumDuePaise))
                    }
                }
            }
        }

        // Confirmation card after submitting payment proof
        state.lastFeeSubmission?.let { sub ->
            Surface(
                color = SarthiColors.SuccessBg,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.SuccessText.copy(alpha = 0.35f)),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            Icons.Outlined.CheckCircle,
                            contentDescription = null,
                            tint = SarthiColors.SuccessText,
                            modifier = Modifier.size(20.dp),
                        )
                        Text(
                            "Payment Submitted for Verification",
                            style = MaterialTheme.typography.titleSmall,
                            color = SarthiColors.SuccessText,
                        )
                    }
                    Text(
                        "UTR: ${sub.utrRef.ifBlank { "-" }} · Claimed: ${formatPaiseInr(sub.claimedAmountPaise)} · Periods: ${sub.billingPeriods.joinToString(", ") { formatPeriodLabel(it) }}",
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.Ink,
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        FeeStatusPill(sub.status)
                        TextButton(onClick = { vm?.clearLastFeeSubmission() }) {
                            Text("Dismiss")
                        }
                    }
                }
            }
        }

        // Active Eligible Offers & Bundles
        if (offers.isNotEmpty()) {
            Surface(
                color = SarthiColors.GoldSoft,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Gold.copy(alpha = 0.45f)),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            Icons.Outlined.LocalOffer,
                            contentDescription = null,
                            tint = SarthiColors.GoldDark,
                            modifier = Modifier.size(18.dp),
                        )
                        Text(
                            "Eligible Offers & Bundles (${offers.size})",
                            style = MaterialTheme.typography.titleSmall,
                            color = SarthiColors.Navy,
                        )
                    }
                    offers.forEach { offer ->
                        val isSelected = selectedOfferId == offer.id
                        Surface(
                            color = if (isSelected) SarthiColors.SurfaceWhite else SarthiColors.SurfaceWhite.copy(alpha = 0.72f),
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(
                                if (isSelected) 1.5.dp else 1.dp,
                                if (isSelected) SarthiColors.Navy else SarthiColors.Border,
                            ),
                            onClick = {
                                selectedOfferId = if (isSelected) null else offer.id
                            },
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        offer.title,
                                        style = MaterialTheme.typography.labelLarge,
                                        color = SarthiColors.Navy,
                                    )
                                    if (offer.description.isNotBlank()) {
                                        Text(
                                            offer.description,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = SarthiColors.InkSubtle,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                    if (offer.minMonths > 1) {
                                        Text(
                                            "Min ${offer.minMonths} month(s)",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = SarthiColors.InkMuted,
                                        )
                                    }
                                }
                                Spacer(modifier = Modifier.width(8.dp))
                                StatusPill(
                                    FeeOfferBadgeText(offer),
                                    if (isSelected) SarthiColors.Navy else SarthiColors.GoldSoft,
                                    if (isSelected) Color.White else SarthiColors.GoldDark,
                                )
                            }
                        }
                    }
                }
            }
        }

        FeeLedgerPanel(dto = overview?.feeDto, ledgerFallback = overview?.monthlyLedger)
        // Monthly Dues Multi-Month Selector & Advance Payment
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Select Months to Pay",
                        style = MaterialTheme.typography.titleSmall,
                        color = SarthiColors.Navy,
                    )
                    FilterChip(
                        selected = isAdvanceMode,
                        onClick = {
                            isAdvanceMode = !isAdvanceMode
                            selectedPeriods = emptyList()
                        },
                        label = { Text(if (isAdvanceMode) "Advance Mode" else "Advance Pay") },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = SarthiColors.Navy,
                            selectedLabelColor = Color.White,
                        ),
                    )
                }

                if (!isAdvanceMode) {
                    if (invoices.isEmpty()) {
                        Text(
                            "No monthly invoices generated yet. Switch to Advance Pay to pay upcoming months.",
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                    } else {
                        invoices.sortedByDescending { it.billingPeriod }.forEach { inv ->
                            val selectable = inv.status == "unpaid" || inv.status == "partial"
                            val checked = inv.billingPeriod in selectedPeriods
                            Surface(
                                color = if (checked) SarthiColors.InfoBg.copy(alpha = 0.45f) else SarthiColors.Canvas,
                                shape = RoundedCornerShape(8.dp),
                                border = BorderStroke(1.dp, if (checked) SarthiColors.Navy else SarthiColors.Border),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    if (selectable) {
                                        Checkbox(
                                            checked = checked,
                                            onCheckedChange = { nowChecked ->
                                                selectedPeriods = if (nowChecked) {
                                                    (selectedPeriods + inv.billingPeriod).distinct()
                                                } else {
                                                    selectedPeriods - inv.billingPeriod
                                                }
                                            },
                                        )
                                    } else {
                                        Spacer(modifier = Modifier.width(10.dp))
                                    }
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            formatPeriodLabel(inv.billingPeriod),
                                            style = MaterialTheme.typography.labelLarge,
                                            color = SarthiColors.Navy,
                                        )
                                        Text(
                                            "Due ${inv.dueDate.ifBlank { "-" }} · Paid ${formatPaiseInr(inv.paidPaise)}",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = SarthiColors.InkSubtle,
                                        )
                                    }
                                    Column(horizontalAlignment = Alignment.End) {
                                        Text(
                                            formatPaiseInr(if (inv.duePaise > 0L) inv.duePaise else inv.totalPaise),
                                            style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                            color = SarthiColors.Navy,
                                        )
                                        Spacer(modifier = Modifier.height(2.dp))
                                        FeeStatusPill(inv.status)
                                    }
                                }
                            }
                        }
                    }
                } else {
                    Text(
                        "Choose one or more upcoming months for advance payment:",
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.InkSubtle,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        advancePeriods.forEach { period ->
                            val selected = period in selectedPeriods
                            FilterChip(
                                selected = selected,
                                onClick = {
                                    selectedPeriods = if (selected) {
                                        selectedPeriods - period
                                    } else {
                                        (selectedPeriods + period).distinct()
                                    }
                                },
                                label = { Text(formatPeriodLabel(period)) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = SarthiColors.Navy,
                                    selectedLabelColor = Color.White,
                                ),
                            )
                        }
                    }
                }

                if (!isAdvanceMode) {
                    Text("Exact amount for each month (₹)", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Navy)
                    FeeAllocationEditor(overview?.feeDto?.monthlyLedger ?: overview?.monthlyLedger, allocationText) { values ->
                        allocationText = values
                        selectedPeriods = values.filterValues { it.isNotBlank() }.keys.sorted()
                    }
                }
                // Transparent Quote Breakdown
                if (state.feeQuoteLoading) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        Text("Calculating quote...", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                    }
                } else if (quote != null && selectedPeriods.isNotEmpty()) {
                    Surface(
                        color = SarthiColors.SurfaceSubtle,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, SarthiColors.Border),
                    ) {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                "Transparent Fee Quote (${selectedPeriods.size} mo)",
                                style = MaterialTheme.typography.labelLarge,
                                color = SarthiColors.Navy,
                            )
                            quote.lineItems.forEach { item ->
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(
                                        item.label.ifBlank { formatPeriodLabel(item.billingPeriod) },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.InkMuted,
                                    )
                                    Text(
                                        formatPaiseInr(item.amountPaise),
                                        style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                        color = SarthiColors.Ink,
                                    )
                                }
                            }
                            HorizontalDivider(color = SarthiColors.Border)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text("Subtotal", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                                Text(
                                    formatPaiseInr(quote.basePaise),
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.Ink,
                                )
                            }
                            if (quote.discountPaise > 0L) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(
                                        "Discount${quote.appliedOffer?.title?.let { " ($it)" }.orEmpty()}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = SarthiColors.SuccessText,
                                    )
                                    Text(
                                        "-${formatPaiseInr(quote.discountPaise)}",
                                        style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                        color = SarthiColors.SuccessText,
                                    )
                                }
                            }
                            if (!quote.rejectionReason.isNullOrBlank()) {
                                Text(
                                    "Offer note: ${quote.rejectionReason}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = SarthiColors.WarningText,
                                )
                            }
                            HorizontalDivider(color = SarthiColors.Border)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(
                                    "Payable Total",
                                    style = MaterialTheme.typography.titleSmall,
                                    color = SarthiColors.Navy,
                                )
                                Text(
                                    formatPaiseInr(quote.payablePaise),
                                    style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.Navy,
                                )
                            }
                        }
                    }
                }
            }
        }

        // School QR Display + UPI ID Copy
        if (billingSettings != null && (billingSettings.upiId.isNotBlank() || !qrPreviewUrl.isNullOrBlank())) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            Icons.Outlined.QrCode2,
                            contentDescription = null,
                            tint = SarthiColors.Navy,
                            modifier = Modifier.size(18.dp),
                        )
                        Text(
                            "Scan School QR / Pay via UPI",
                            style = MaterialTheme.typography.titleSmall,
                            color = SarthiColors.Navy,
                        )
                    }
                    if (!qrPreviewUrl.isNullOrBlank()) {
                        SmartSchoolImage(
                            url = qrPreviewUrl,
                            contentDescription = "School Payment QR Code",
                            contentScale = ContentScale.Fit,
                            modifier = Modifier
                                .size(210.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(SarthiColors.SurfaceSubtle),
                        ) {
                            Box(
                                modifier = Modifier.size(210.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(
                                    Icons.Outlined.QrCode2,
                                    contentDescription = null,
                                    tint = SarthiColors.InkSubtle,
                                    modifier = Modifier.size(48.dp),
                                )
                            }
                        }
                    }
                    if (billingSettings.payeeName.isNotBlank()) {
                        Text(
                            billingSettings.payeeName,
                            style = MaterialTheme.typography.labelLarge,
                            color = SarthiColors.Ink,
                        )
                    }
                    if (billingSettings.upiId.isNotBlank()) {
                        Surface(
                            color = SarthiColors.SurfaceSubtle,
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, SarthiColors.Border),
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    billingSettings.upiId,
                                    style = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.Navy,
                                )
                                IconButton(
                                    onClick = {
                                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                        cm.setPrimaryClip(ClipData.newPlainText("UPI ID", billingSettings.upiId))
                                        Toast.makeText(context, "UPI ID copied", Toast.LENGTH_SHORT).show()
                                    },
                                    modifier = Modifier.size(28.dp),
                                ) {
                                    Icon(
                                        Icons.Outlined.ContentCopy,
                                        contentDescription = "Copy UPI ID",
                                        tint = SarthiColors.Navy,
                                        modifier = Modifier.size(16.dp),
                                    )
                                }
                            }
                        }
                    }
                    if (billingSettings.paymentInstructions.isNotBlank()) {
                        Text(
                            billingSettings.paymentInstructions,
                            style = MaterialTheme.typography.bodySmall,
                            color = SarthiColors.InkSubtle,
                        )
                    }
                }
            }
        }

        // Submit Payment Proof Form
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    "Already Paid? Submit Proof",
                    style = MaterialTheme.typography.titleSmall,
                    color = SarthiColors.Navy,
                )
                UnifiedFileUploaderBar(
                    label = "Payment Screenshot",
                    folder = "payment-proofs",
                    allowDocuments = false,
                    allowCrop = false,
                    currentUrl = uploadedProof?.url,
                    currentName = uploadedProof?.fileName,
                    onUploadBytes = { fileName, contentType, bytes, width, height, magicHex ->
                        vm?.uploadMediaToR2(
                            folder = "payment-proofs",
                            fileName = fileName,
                            contentType = contentType,
                            bytes = bytes,
                            width = width,
                            height = height,
                            magicHex = magicHex,
                        ) ?: Result.failure(IllegalStateException("Uploader unavailable."))
                    },
                    onUploaded = { res ->
                        uploadedProof = res
                        submitError = null
                    },
                    onRemove = { uploadedProof = null },
                )
                OutlinedTextField(
                    value = utrRef,
                    onValueChange = { utrRef = it.trim() },
                    label = { Text("UTR / Reference Number *") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                SarthiNumericField(
                    value = amountInput,
                    onValueChange = { amountInput = it },
                    label = "Amount Paid (₹) *",
                    decimal = true,
                    minValue = 0.0,
                    modifier = Modifier.fillMaxWidth(),
                )
                SarthiDateField(
                    value = paymentDate,
                    onValueChange = { paymentDate = it },
                    label = "Payment Date",
                    maxDate = todayIsoDate(),
                    supportingText = "Leave blank to use today.",
                    modifier = Modifier.fillMaxWidth(),
                )
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(listOf("upi", "bank_transfer", "cash", "cheque")) { m ->
                        FilterChip(
                            selected = paymentMode == m,
                            onClick = { paymentMode = m },
                            label = { Text(m.replace('_', ' ').uppercase(Locale.US)) },
                        )
                    }
                }
                OutlinedTextField(
                    value = remarks,
                    onValueChange = { remarks = it },
                    label = { Text("Remarks (optional)") },
                    modifier = Modifier.fillMaxWidth(),
                )
                if (!submitError.isNullOrBlank()) {
                    Text(
                        submitError.orEmpty(),
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.DangerText,
                    )
                }
                val isSubmitting = state.isBusy("fee_submit")
                Button(
                    onClick = {
                        val paise = rupeesTextToPaise(amountInput)
                        when {
                            selectedPeriods.isEmpty() -> submitError = "Select at least one billing month."
                            !isAdvanceMode && allocationsFromText(allocationText).isNullOrEmpty() -> submitError = "Enter exact amount for each selected month."
                            utrRef.isBlank() -> submitError = "Enter the UTR / payment reference number."
                            paise == null || paise <= 0L -> submitError = "Enter a valid positive amount."
                            !isValidIsoDateOrBlank(paymentDate.trim()) ->
                                submitError = "Payment date must be a real date in YYYY-MM-DD format."
                            else -> {
                                submitError = null
                                vm?.submitStudentFeePayment(
                                    FeePaymentSubmissionRequest(
                                        schoolId = state.envConfig.schoolId,
                                        billingPeriods = selectedPeriods.sorted(),
                                        offerId = selectedOfferId,
                                        claimedAmountPaise = paise,
                                        paymentMode = paymentMode,
                                        utrRef = utrRef,
                                        paymentDate = paymentDate.ifBlank { todayIsoDate() },
                                        proofStorageKey = uploadedProof?.key?.takeIf { it.isNotBlank() },
                                        remarks = remarks.takeIf { it.isNotBlank() },
                                        isAdvance = isAdvanceMode,
                                        allowUnallocatedOnly = isAdvanceMode && selectedPeriods.isEmpty(),
                                        allocations = if (isAdvanceMode) selectedPeriods.map { period ->
                                            val item = quote?.lineItems?.firstOrNull { it.billingPeriod == period }
                                            com.successsarthi.app.data.model.FeeAllocationInputDto(period, item?.amountPaise ?: 0L)
                                        }.filter { it.amountPaise > 0L } else allocationsFromText(allocationText).orEmpty(),
                                        idempotencyKey = draftIdempotencyKey,
                                    )
                                ) { res ->
                                    if (res.isSuccess) {
                                        utrRef = ""
                                        remarks = ""
                                        uploadedProof = null
                                        selectedOfferId = null
                                        draftIdempotencyKey = "android_${student.id}_${UUID.randomUUID()}"
                                    } else {
                                        submitError = res.exceptionOrNull()?.message ?: "Submission failed."
                                    }
                                }
                            }
                        }
                    },
                    enabled = !isSubmitting,
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (isSubmitting) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = Color.White,
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                    }
                    Text(if (isSubmitting) "Submitting..." else "Payment Done — Submit for Verification")
                }
            }
        }

        // Payment Submissions History
        if (submissions.isNotEmpty()) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        "Payment Submissions (${submissions.size})",
                        style = MaterialTheme.typography.titleSmall,
                        color = SarthiColors.Navy,
                    )
                    submissions.forEach { sub ->
                        SubmissionHistoryRow(
                            sub = sub,
                            onViewReceipt = { receiptId ->
                                vm?.loadFeeReceipt(receiptId)
                                receiptDialogOpen = true
                            },
                        )
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            }
        }

        // Verified Receipts
        if (receipts.isNotEmpty()) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        "Receipts (${receipts.size})",
                        style = MaterialTheme.typography.titleSmall,
                        color = SarthiColors.Navy,
                    )
                    receipts.forEach { r ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    r.receiptNumber,
                                    style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.Navy,
                                )
                                Text(
                                    "${r.issuedAt.take(10)} · ${r.billingPeriods.joinToString(", ") { formatPeriodLabel(it) }}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = SarthiColors.InkSubtle,
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    formatPaiseInr(r.paidAmountPaise),
                                    style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.SuccessText,
                                )
                                TextButton(onClick = {
                                    vm?.loadFeeReceipt(r.id)
                                    receiptDialogOpen = true
                                }) {
                                    Text("View")
                                }
                            }
                        }
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            }
        }

        // Legacy Bills (backward compatibility)
        if (sortedBills.isNotEmpty()) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        "Counter Bills (${sortedBills.size})",
                        style = MaterialTheme.typography.titleSmall,
                        color = SarthiColors.Navy,
                    )
                    sortedBills.forEach { b ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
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
                        HorizontalDivider(color = SarthiColors.Border)
                    }
                }
            }
        } else if (invoices.isEmpty() && submissions.isEmpty() && receipts.isEmpty()) {
            EmptyStateCard(
                icon = Icons.Outlined.ReceiptLong,
                title = "No Bills Recorded",
                message = "Monthly invoices, submitted proofs, and verified receipts will show here.",
            )
        }
    }

    if (receiptDialogOpen) {
        FeeReceiptDetailDialog(
            receipt = state.activeFeeReceipt,
            isLoading = state.feeReceiptLoading,
            onDismiss = {
                receiptDialogOpen = false
                vm?.clearActiveFeeReceipt()
            },
        )
    }
}

@Composable
private fun SubmissionHistoryRow(
    sub: FeePaymentSubmissionDto,
    onViewReceipt: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    "UTR: ${sub.utrRef.ifBlank { "-" }}",
                    style = MaterialTheme.typography.labelLarge.copy(fontFamily = JetBrainsMonoFont),
                    color = SarthiColors.Navy,
                )
                Text(
                    "${sub.paymentDate} · ${sub.paymentMode.uppercase(Locale.US)} · ${sub.billingPeriods.joinToString(", ") { formatPeriodLabel(it) }}",
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.InkSubtle,
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    formatPaiseInr(sub.verifiedAmountPaise ?: sub.claimedAmountPaise),
                    style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                    color = SarthiColors.Navy,
                )
                FeeStatusPill(sub.status)
            }
        }
        if (!sub.rejectionReason.isNullOrBlank()) {
            Text(
                "Reason: ${sub.rejectionReason}",
                style = MaterialTheme.typography.bodySmall,
                color = SarthiColors.DangerText,
            )
        }
        if (!sub.receiptId.isNullOrBlank()) {
            OutlinedButton(onClick = { onViewReceipt(sub.receiptId) }) {
                Text("View Receipt ${sub.receiptNumber.orEmpty()}")
            }
        }
    }
}

@Composable
internal fun FeeReceiptDetailDialog(
    receipt: FeeReceiptDto?,
    isLoading: Boolean,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.large,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(
                modifier = Modifier.fillMaxWidth().padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    "Payment Receipt",
                    style = MaterialTheme.typography.titleMedium,
                    color = SarthiColors.Navy,
                )
                if (isLoading) {
                    Box(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        CircularProgressIndicator()
                    }
                } else if (receipt == null) {
                    Text(
                        "Receipt details unavailable.",
                        style = MaterialTheme.typography.bodySmall,
                        color = SarthiColors.InkSubtle,
                    )
                } else {
                    Text(
                        receipt.receiptNumber,
                        style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                        color = SarthiColors.Navy,
                    )
                    HorizontalDivider(color = SarthiColors.Border)
                    ReceiptRow("Student", "${receipt.studentName} (${receipt.className})")
                    ReceiptRow("Issued", receipt.issuedAt.take(16).replace('T', ' '))
                    ReceiptRow("Periods", receipt.billingPeriods.joinToString(", ") { formatPeriodLabel(it) })
                    ReceiptRow("Mode / UTR", "${receipt.paymentMode.uppercase(Locale.US)} · ${receipt.utrRef}")
                    ReceiptRow("Base Amount", formatPaiseInr(receipt.baseAmountPaise))
                    if (receipt.discountPaise > 0L) {
                        ReceiptRow("Discount", "-${formatPaiseInr(receipt.discountPaise)}")
                    }
                    if (receipt.lateFeePaise > 0L) {
                        ReceiptRow("Late Fee", formatPaiseInr(receipt.lateFeePaise))
                    }
                    if (receipt.advanceCreditPaise > 0L) {
                        ReceiptRow("Advance Credit", formatPaiseInr(receipt.advanceCreditPaise))
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                    ReceiptRow("Paid Amount", formatPaiseInr(receipt.paidAmountPaise))
                    if (receipt.verifiedByName.isNotBlank()) {
                        ReceiptRow("Verified By", receipt.verifiedByName)
                    }
                }
                Spacer(modifier = Modifier.height(6.dp))
                Button(
                    onClick = onDismiss,
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Close")
                }
            }
        }
    }
}

@Composable
private fun ReceiptRow(label: String, value: String) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
        Text(
            value,
            style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.SemiBold),
            color = SarthiColors.Ink,
        )
    }
}
