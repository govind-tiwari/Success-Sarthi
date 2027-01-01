package com.successsarthi.app.data.model

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames

/**
 * Integer-paise formatting helper using ZERO floating-point arithmetic.
 * Uses Indian digit grouping (e.g., 12345678L -> "₹1,23,456.78", 200000L -> "₹2,000").
 */
fun formatPaiseInr(paise: Long): String {
    val isNegative = paise < 0L
    val absPaise = if (isNegative) -paise else paise
    val rupees = absPaise / 100L
    val remPaise = absPaise % 100L

    val raw = rupees.toString()
    val grouped = if (raw.length <= 3) {
        raw
    } else {
        val last3 = raw.takeLast(3)
        val rest = raw.dropLast(3)
        val sb = StringBuilder()
        var i = 0
        val firstChunkLen = rest.length % 2
        if (firstChunkLen > 0) {
            sb.append(rest.substring(0, firstChunkLen))
            i = firstChunkLen
            if (i < rest.length) sb.append(',')
        }
        while (i < rest.length) {
            sb.append(rest.substring(i, i + 2))
            i += 2
            if (i < rest.length) sb.append(',')
        }
        sb.append(',').append(last3)
        sb.toString()
    }

    val prefix = if (isNegative) "-₹" else "₹"
    return if (remPaise == 0L) {
        "$prefix$grouped"
    } else {
        val paiseStr = remPaise.toString().padStart(2, '0')
        "$prefix$grouped.$paiseStr"
    }
}

/**
 * Strictly parses a rupee string (e.g. "2000", "2000.5", "2000.50") into integer paise
 * without floating-point arithmetic. Returns null if invalid or negative.
 */
fun rupeesTextToPaise(input: String): Long? {
    val clean = input.trim().replace(",", "").replace("₹", "").trim()
    if (clean.isEmpty()) return null
    val parts = clean.split('.')
    if (parts.size > 2) return null
    val wholePart = parts[0].ifEmpty { "0" }
    if (!wholePart.all { it.isDigit() }) return null
    val rupees = wholePart.toLongOrNull() ?: return null
    val fracPaise = if (parts.size == 2) {
        val frac = parts[1]
        if (!frac.all { it.isDigit() }) return null
        when (frac.length) {
            0 -> 0L
            1 -> (frac.toLongOrNull() ?: return null) * 10L
            2 -> frac.toLongOrNull() ?: return null
            else -> return null
        }
    } else {
        0L
    }
    return rupees * 100L + fracPaise
}

/**
 * Formats YYYY-MM billing period as a readable label (e.g. "2026-12" -> "Dec 2026").
 */
fun formatPeriodLabel(period: String): String {
    val parts = period.split('-')
    if (parts.size != 2) return period
    val monthNames = arrayOf(
        "Jan", "Feb", "Mar", "Apr", "May", "Jun",
        "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    )
    val monthIdx = parts[1].toIntOrNull()?.minus(1) ?: return period
    return if (monthIdx in monthNames.indices) "${monthNames[monthIdx]} ${parts[0]}" else period
}

/**
 * Formats integer basis points (bps) as a clean percent string (e.g. 1000 -> "10%", 750 -> "7.5%").
 */
fun formatBpsPercent(bps: Int): String {
    val whole = bps / 100
    val frac = bps % 100
    return if (frac == 0) {
        "$whole%"
    } else {
        val fracStr = frac.toString().padStart(2, '0').trimEnd('0')
        "$whole.$fracStr%"
    }
}

@Serializable
data class BillingSettingsDto(
    val schoolId: String = "success-sarthi",
    val upiId: String = "",
    @SerialName("upiPayeeName")
    val payeeName: String = "",
    val qrStorageKey: String = "",
    @SerialName("qrCodeUrl")
    val qrImageUrl: String = "",
    val dueDayOfMonth: Int = 1,
    val graceDays: Int = 5,
    val lateFeePaise: Long = 0L,
    val receiptPrefix: String = "RCP",
    val receiptNextSeq: Int = 1,
    @SerialName("autoGenerateMonthly")
    val autoMonthlyBillingEnabled: Boolean = true,
    val paymentInstructions: String = "",
    val updatedAt: String? = null,
)

@Serializable
data class StudentFeeEnrollmentDto(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val studentId: String = "",
    val className: String = "",
    val section: String = "",
    val enrollmentDate: String = "",
    val startPeriod: String = "",
    val monthlyFeePaise: Long = 0L,
    val status: String = "active",
    val initialPaymentStatus: String = "unpaid",
    val admissionType: String = "new",
    val joiningDate: String? = null,
    val pendingFromMonth: String? = null,
    val openingBalancePaise: Long = 0L,
    val updatedAt: String? = null,
)

@Serializable
data class FeeOfferDto(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val code: String = "",
    val title: String = "",
    val description: String = "",
    val offerType: String = "fixed", // fixed | percentage | bundle | advance
    val scope: String = "global", // global | class | student
    val isPublic: Boolean = false,
    val targetClassNames: List<String> = emptyList(),
    val targetStudentIds: List<String> = emptyList(),
    val discountPaise: Long = 0L,
    val discountBps: Int = 0,
    val bundleMonths: Int? = null,
    val bundleTotalPaise: Long? = null,
    val applicablePeriods: List<String> = emptyList(),
    val minMonths: Int = 1,
    val startDate: String? = null,
    val expiryDate: String? = null,
    val maxRedemptions: Int? = null,
    val redemptionsCount: Int = 0,
    val isActive: Boolean = true,
    val createdAt: String? = null,
    val updatedAt: String? = null,
)

@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class FeeInvoiceDto(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val studentId: String = "",
    val studentName: String = "",
    val className: String = "",
    val billingPeriod: String = "",
    val dueDate: String = "",
    val baseAmountPaise: Long = 0L,
    val discountPaise: Long = 0L,
    val lateFeePaise: Long = 0L,
    @JsonNames("amountDuePaise")
    val totalPaise: Long = 0L,
    @JsonNames("amountPaidPaise")
    val paidPaise: Long = 0L,
    @SerialName("duePaise")
    val rawDuePaise: Long? = null,
    val status: String = "unpaid", // unpaid | partial | pending_verification | paid | waived | cancelled
    val appliedOfferId: String? = null,
    val appliedOfferTitle: String? = null,
    val notes: String = "",
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    val duePaise: Long
        get() = rawDuePaise ?: (totalPaise - paidPaise).coerceAtLeast(0L)
}

@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class FeePaymentSubmissionDto(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val studentId: String = "",
    val studentName: String = "",
    val className: String = "",
    @JsonNames("selectedPeriods")
    val billingPeriods: List<String> = emptyList(),
    val offerId: String? = null,
    val offerTitle: String? = null,
    @JsonNames("submittedAmountPaise")
    val claimedAmountPaise: Long = 0L,
    val verifiedAmountPaise: Long? = null,
    val paymentMode: String = "upi",
    @JsonNames("referenceUtr")
    val utrRef: String = "",
    val paymentDate: String = "",
    @JsonNames("proofR2Key")
    val proofStorageKey: String = "",
    @JsonNames("proofUrl")
    val proofDownloadUrl: String = "",
    @JsonNames("notes")
    val remarks: String = "",
    val isAdvance: Boolean = false,
    val status: String = "pending_verification", // pending_verification | verified | rejected
    val rejectionReason: String? = null,
    val idempotencyKey: String = "",
    val receiptId: String? = null,
    val receiptNumber: String? = null,
    val submittedAt: String? = null,
    val reviewedBy: String? = null,
    val reviewedAt: String? = null,
)

@Serializable
data class FeeLedgerEntryDto(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val studentId: String = "",
    val billingPeriod: String? = null,
    val entryType: String = "charge", // charge | discount | late_fee | payment | advance_credit | refund | adjustment | reversal
    val amountPaise: Long = 0L,
    val direction: String = "debit", // debit | credit
    val referenceType: String? = null,
    val referenceId: String? = null,
    val description: String = "",
    val createdAt: String? = null,
)

@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class FeeReceiptDto(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val receiptNumber: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val className: String = "",
    val submissionId: String? = null,
    val billingPeriods: List<String> = emptyList(),
    val baseAmountPaise: Long = 0L,
    val discountPaise: Long = 0L,
    val lateFeePaise: Long = 0L,
    @JsonNames("amountPaise")
    val paidAmountPaise: Long = 0L,
    val advanceCreditPaise: Long = 0L,
    val paymentMode: String = "upi",
    @JsonNames("referenceUtr")
    val utrRef: String = "",
    val issuedAt: String = "",
    val verifiedByName: String = "",
    val offerTitle: String? = null,
    val storageKey: String? = null,
)

@Serializable
data class FeeQuoteLineItemDto(
    val billingPeriod: String = "",
    val label: String = "",
    val amountPaise: Long = 0L,
)

@Serializable
data class FeeQuoteDto(
    val basePaise: Long = 0L,
    val discountPaise: Long = 0L,
    val payablePaise: Long = 0L,
    val lineItems: List<FeeQuoteLineItemDto> = emptyList(),
    val appliedOffer: FeeOfferDto? = null,
    val rejectionReason: String? = null,
)

@Serializable
data class StudentFinancialSummaryDto(
    val totalGeneratedPaise: Long = 0L,
    val totalVerifiedPaise: Long = 0L,
    val outstandingPaise: Long = 0L,
    val pendingVerificationPaise: Long = 0L,
    val advanceBalancePaise: Long = 0L,
    val monthlyFeePaise: Long = 0L,
    val openingBalancePaise: Long = 0L,
    val monthlyDuePaise: Long = 0L,
    val lumpSumDuePaise: Long = 0L,
    val unknownFeePeriods: List<String> = emptyList(),
    val overAllocatedPaise: Long = 0L,
)

/**
 * Server-computed month-wise fee ledger row (joining..current). The APK
 * renders these rows exactly as returned; it never recomputes dues.
 * feePaise/outstandingPaise are null when the historical fee is unknown
 * and flagged for admin reconciliation.
 */
@Serializable
data class MonthlyFeeLedgerRowDto(
    val period: String = "",
    val dueDate: String = "",
    val feePaise: Long? = null,
    val feeSource: String = "unknown",
    val discountPaise: Long = 0L,
    val lateFeePaise: Long = 0L,
    val payablePaise: Long? = null,
    val allocatedPaise: Long = 0L,
    val outstandingPaise: Long? = null,
    val overAllocatedPaise: Long = 0L,
    val status: String = "unpaid", // paid | partial | unpaid | unknown_fee
    val invoiceId: String? = null,
    val flags: List<String> = emptyList(),
)

@Serializable
data class FeeReconciliationIssueDto(
    val code: String = "",
    val period: String? = null,
    val detail: String = "",
    val amountPaise: Long? = null,
)

@Serializable
data class MonthlyFeeLedgerDto(
    val startPeriod: String = "",
    val currentPeriod: String = "",
    val endPeriod: String? = null,
    val rows: List<MonthlyFeeLedgerRowDto> = emptyList(),
    val monthlyOutstandingPaise: Long = 0L,
    val nonMonthOutstandingPaise: Long = 0L,
    val totalOutstandingPaise: Long = 0L,
    val totalFeePaise: Long = 0L,
    val totalAllocatedPaise: Long = 0L,
    val overAllocatedPaise: Long = 0L,
    val unknownFeePeriods: List<String> = emptyList(),
    val reconciliation: List<FeeReconciliationIssueDto> = emptyList(),
)

@Serializable
data class StudentFeeOverviewResponse(
    val enrollment: StudentFeeEnrollmentDto? = null,
    val summary: StudentFinancialSummaryDto = StudentFinancialSummaryDto(),
    val monthlyLedger: MonthlyFeeLedgerDto? = null,
    val reconciliation: List<FeeReconciliationIssueDto> = emptyList(),
    val invoices: List<FeeInvoiceDto> = emptyList(),
    val submissions: List<FeePaymentSubmissionDto> = emptyList(),
    val ledger: List<FeeLedgerEntryDto> = emptyList(),
    val receipts: List<FeeReceiptDto> = emptyList(),
    val offers: List<FeeOfferDto> = emptyList(),
    val settings: BillingSettingsDto = BillingSettingsDto(),
    val admissionType: String? = null,
    val joiningDate: String? = null,
    val pendingFromMonth: String? = null,
    val monthlyFeePaise: Long? = null,
    val openingBalancePaise: Long? = null,
)

@Serializable
data class AdminStudentFeeOverviewResponse(
    val student: StudentRecord? = null,
    val enrollment: StudentFeeEnrollmentDto? = null,
    val summary: StudentFinancialSummaryDto = StudentFinancialSummaryDto(),
    val monthlyLedger: MonthlyFeeLedgerDto? = null,
    val reconciliation: List<FeeReconciliationIssueDto> = emptyList(),
    val invoices: List<FeeInvoiceDto> = emptyList(),
    val submissions: List<FeePaymentSubmissionDto> = emptyList(),
    val ledger: List<FeeLedgerEntryDto> = emptyList(),
    val receipts: List<FeeReceiptDto> = emptyList(),
    val offers: List<FeeOfferDto> = emptyList(),
)

@Serializable
data class FeeQuoteRequest(
    val schoolId: String,
    val studentId: String? = null,
    val className: String? = null,
    val billingPeriods: List<String>,
    val offerId: String? = null,
)

@Serializable
data class FeePaymentSubmissionRequest(
    val schoolId: String,
    val billingPeriods: List<String>,
    val offerId: String? = null,
    val claimedAmountPaise: Long,
    val paymentMode: String = "upi",
    val utrRef: String,
    val paymentDate: String,
    val proofStorageKey: String? = null,
    val remarks: String? = null,
    val isAdvance: Boolean = false,
    val idempotencyKey: String,
)

@Serializable
data class AdminEnrollFeeRequest(
    val schoolId: String,
    val studentId: String,
    val className: String,
    val section: String? = null,
    val enrollmentDate: String,
    val monthlyFeePaise: Long,
    val initialPaymentStatus: String? = null,
    val admissionType: String = "new",
    val joiningDate: String? = null,
    val pendingFromMonth: String? = null,
    val openingBalancePaise: Long = 0L,
)

@Serializable
data class GenerateMonthlyBillingRequest(
    val schoolId: String,
    val period: String? = null,
    val dryRun: Boolean = false,
)

@Serializable
data class GenerateMonthlyBillingResponse(
    val ok: Boolean = true,
    val period: String = "",
    val dryRun: Boolean = false,
    val createdCount: Int = 0,
    val skippedCount: Int = 0,
    @SerialName("totalPaise")
    val totalAmountPaise: Long = 0L,
    val message: String? = null,
    val details: JsonElement? = null,
)

@Serializable
data class ReminderChannelsDto(
    val sms: Boolean = false,
    val email: Boolean = true,
    val portal: Boolean = true,
)

@Serializable
data class SendFeeReminderRequest(
    val schoolId: String,
    val studentId: String,
    val billingPeriods: List<String>,
    val message: String? = null,
    val customMessage: String? = null,
    val selectedPhones: List<String>? = null,
    val selectedEmail: String? = null,
    val channels: ReminderChannelsDto? = null,
)

@Serializable
data class FeeReminderResponse(
    val ok: Boolean = true,
    val studentId: String = "",
    val outstandingPaise: Long = 0L,
    val periods: List<String> = emptyList(),
    val emailQueued: Boolean = false,
    val smsStatus: String? = null,
    val smsReason: String? = null,
    val emailStatus: String? = null,
    val portalNotified: Boolean = false,
    val warnings: List<String> = emptyList(),
    val message: String? = null,
    val channels: JsonElement? = null,
)

@Serializable
/**
 * Admin fee change for exactly the intended month(s): scope=month uses
 * [periods]; scope=special|class uses [effectiveFromPeriod]. Reason is
 * required server-side (audit + other-admin notification).
 */
@Serializable
data class FeeChangeRequestDto(
    val scope: String, // month | special | class
    val monthlyFeePaise: Long,
    val periods: List<String>? = null,
    val effectiveFromPeriod: String? = null,
    val effectiveToPeriod: String? = null,
    val className: String? = null,
    val section: String? = null,
    val reason: String,
)

@Serializable
data class StudentFeeUpdateRequest(
    val schoolId: String,
    val admissionType: String? = null,
    val joiningDate: String? = null,
    val pendingFromMonth: String? = null,
    val monthlyFeePaise: Long? = null,
    val openingBalancePaise: Long? = null,
    val guardianPhones: List<String>? = null,
    val guardianEmail: String? = null,
    val feeChange: FeeChangeRequestDto? = null,
    val reason: String? = null,
)

@Serializable
data class BillingSettingsEnvelope(
    val settings: BillingSettingsDto = BillingSettingsDto(),
)

@Serializable
data class FeeOffersEnvelope(
    val offers: List<FeeOfferDto> = emptyList(),
)

@Serializable
data class FeeOfferEnvelope(
    val offer: FeeOfferDto,
)

@Serializable
data class FeeQuoteEnvelope(
    val quote: FeeQuoteDto = FeeQuoteDto(),
)

@Serializable
data class FeeSubmissionsEnvelope(
    val submissions: List<FeePaymentSubmissionDto> = emptyList(),
)

@Serializable
data class FeeSubmissionEnvelope(
    val submission: FeePaymentSubmissionDto,
)

@Serializable
data class FeeReceiptEnvelope(
    val receipt: FeeReceiptDto,
)
