package com.successsarthi.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.model.FeeAllocationInputDto
import com.successsarthi.app.data.model.FeeLedgerDto
import com.successsarthi.app.data.model.MonthlyFeeLedgerDto
import com.successsarthi.app.data.model.formatPaiseInr
import com.successsarthi.app.data.model.formatPeriodLabel
import com.successsarthi.app.data.model.rupeesTextToPaise
import com.successsarthi.app.ui.components.SarthiMonthField
import com.successsarthi.app.ui.theme.SarthiColors

fun allocationsFromText(values: Map<String, String>): List<FeeAllocationInputDto>? {
    val out = mutableListOf<FeeAllocationInputDto>()
    for ((period, text) in values) {
        if (text.isBlank()) continue
        val paise = rupeesTextToPaise(text) ?: return null
        if (paise <= 0) return null
        out.add(FeeAllocationInputDto(period, paise))
    }
    return out.sortedBy { it.period }
}

@Composable
fun FeeAllocationEditor(
    ledger: MonthlyFeeLedgerDto?,
    values: Map<String, String>,
    onChange: (Map<String, String>) -> Unit,
) {
    if (ledger == null) {
        Text("Month ledger unavailable; allocations cannot be guessed.", style = MaterialTheme.typography.bodySmall)
        return
    }
    val rows = ledger.rows.filter { (it.outstandingPaise ?: 0L) > 0L || it.status == "unknown_fee" }
    if (rows.isEmpty()) Text("No month outstanding.", style = MaterialTheme.typography.bodySmall)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        rows.forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("${formatPeriodLabel(row.period)} (${row.period})", style = MaterialTheme.typography.bodySmall)
                    Text(
                        "Fee ${row.feePaise?.let { formatPaiseInr(it) } ?: "unknown"} (${row.feeSource}) · paid ${formatPaiseInr(row.allocatedPaise)} · outstanding ${row.outstandingPaise?.let { formatPaiseInr(it) } ?: "unknown"}",
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
                OutlinedTextField(
                    value = values[row.period].orEmpty(),
                    onValueChange = { onChange(values + (row.period to it)) },
                    label = { Text("₹ this month") },
                    enabled = row.outstandingPaise != null,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(0.7f),
                )
            }
        }
    }
}

data class FeeCorrectionInput(
    val scope: String, val periods: List<String>, val effectiveFromPeriod: String?,
    val effectiveToPeriod: String?, val monthlyFeePaise: Long, val reason: String,
)

/** Central ledger panel: admin + student/parent render identical DTO rows. */
@Composable
fun FeeLedgerPanel(
    dto: FeeLedgerDto?,
    ledgerFallback: MonthlyFeeLedgerDto? = null,
    canCorrect: Boolean = false,
    onCorrect: ((FeeCorrectionInput) -> Unit)? = null,
    onApplyAdvance: ((String, List<FeeAllocationInputDto>, String) -> Unit)? = null,
    onReverse: ((String, String, Long, List<FeeAllocationInputDto>, Long, String) -> Unit)? = null,
) {
    val ledger = dto?.monthlyLedger ?: ledgerFallback
    Surface(color = SarthiColors.SurfaceWhite, shape = MaterialTheme.shapes.medium, border = BorderStroke(1.dp, SarthiColors.Border)) {
        Column(modifier = Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Month-wise Fee Ledger", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
            if (ledger == null) {
                Text("Ledger unavailable. Dues are not estimated from legacy balance.", style = MaterialTheme.typography.bodySmall)
                return@Column
            }
            Text(
                "Monthly ${formatPaiseInr(ledger.monthlyOutstandingPaise)} · Non-month ${formatPaiseInr(ledger.nonMonthOutstandingPaise)} · Total ${formatPaiseInr(ledger.totalOutstandingPaise)}" +
                    if (ledger.unknownFeePeriods.isNotEmpty()) " (excludes unknown-fee months)" else "",
                style = MaterialTheme.typography.bodySmall,
            )
            Text("Unallocated advance ${formatPaiseInr(dto?.advance?.unallocatedPaise ?: 0L)}", style = MaterialTheme.typography.bodySmall)
            ledger.rows.forEach { row ->
                Column {
                    Text(
                        "${formatPeriodLabel(row.period)} · due ${row.dueDate} · ${row.status}",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    Text(
                        "Fee ${row.feePaise?.let { formatPaiseInr(it) } ?: "unknown"} (${row.feeSource}) · discount ${formatPaiseInr(row.discountPaise)} · late ${formatPaiseInr(row.lateFeePaise)} · allocated ${formatPaiseInr(row.allocatedPaise)} · outstanding ${row.outstandingPaise?.let { formatPaiseInr(it) } ?: "unknown"}" +
                            if (row.flags.isNotEmpty()) " · ${row.flags.joinToString(", ")}" else "",
                        style = MaterialTheme.typography.labelSmall,
                    )
                }
            }
            val issues = dto?.reconciliation?.takeIf { it.isNotEmpty() } ?: ledger.reconciliation
            if (issues.isNotEmpty()) {
                Text("Reconciliation", style = MaterialTheme.typography.titleSmall)
                issues.forEach { Text("• ${it.period?.plus(": ") ?: ""}${it.detail}", style = MaterialTheme.typography.labelSmall) }
            }
            if (canCorrect && onCorrect != null) {
                var scope by remember { mutableStateOf("month") }
                var period by remember(ledger.currentPeriod) { mutableStateOf(ledger.currentPeriod) }
                var effectiveTo by remember { mutableStateOf("") }
                var feeText by remember { mutableStateOf("") }
                var reason by remember { mutableStateOf("") }
                var error by remember { mutableStateOf<String?>(null) }
                val row = ledger.rows.firstOrNull { it.period == period }
                val revised = rupeesTextToPaise(feeText)
                val updatedDue = if (row != null && revised != null) {
                    maxOf(0L, revised - row.discountPaise + row.lateFeePaise - row.allocatedPaise)
                } else null
                Text("Correct Fee", style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("month" to "One month", "special" to "Student special", "class" to "Class").forEach { (key, label) ->
                        OutlinedButton(onClick = { scope = key }) { Text(if (scope == key) "● $label" else label) }
                    }
                }
                SarthiMonthField(value = period, onValueChange = { period = it }, label = "Month", required = true, modifier = Modifier.fillMaxWidth())
                if (scope != "month") SarthiMonthField(value = effectiveTo, onValueChange = { effectiveTo = it }, label = "To (optional)", modifier = Modifier.fillMaxWidth())
                OutlinedTextField(feeText, { feeText = it }, label = { Text("Revised monthly fee ₹") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                Text(
                    "Original ${row?.feePaise?.let { formatPaiseInr(it) } ?: "unknown"} · Revised ${revised?.let { formatPaiseInr(it) } ?: "—"} · Updated due ${updatedDue?.let { formatPaiseInr(it) } ?: "—"}",
                    style = MaterialTheme.typography.labelSmall,
                )
                OutlinedTextField(reason, { reason = it }, label = { Text("Reason (required, audited)") }, modifier = Modifier.fillMaxWidth())
                error?.let { Text(it, color = SarthiColors.DangerText, style = MaterialTheme.typography.labelSmall) }
                Button(onClick = {
                    if (revised == null || reason.isBlank() || !Regex("^\\d{4}-(0[1-9]|1[0-2])$").matches(period)) {
                        error = "Scope, month, revised fee and reason are required."
                    } else {
                        error = null
                        onCorrect(FeeCorrectionInput(scope, if (scope == "month") listOf(period) else emptyList(),
                            if (scope == "month") null else period, effectiveTo.ifBlank { null }, revised, reason.trim()))
                    }
                }) { Text("Apply Correction") }

                if (onApplyAdvance != null) {
                    var allocText by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
                    dto?.advance?.sources?.forEach { src ->
                        Text("Apply advance ${formatPaiseInr(src.amountPaise)} from ${src.submissionId}", style = MaterialTheme.typography.bodySmall)
                        FeeAllocationEditor(ledger, allocText) { allocText = it }
                        Button(onClick = {
                            val allocs = allocationsFromText(allocText)
                            if (allocs.isNullOrEmpty()) error = "Enter explicit month allocation amounts."
                            else onApplyAdvance(src.submissionId, allocs, reason.ifBlank { "Admin applied unallocated advance" })
                        }) { Text("Apply Advance") }
                    }
                }
                if (onReverse != null) {
                    dto?.submissions?.filter { it.status in listOf("verified", "partially_refunded", "partially_reversed") }?.forEach { sub ->
                        Text("Payment ${sub.id} · ${formatPaiseInr(sub.verifiedAmountPaise ?: sub.claimedAmountPaise)} · unallocated ${formatPaiseInr(sub.unallocatedPaise)}", style = MaterialTheme.typography.labelSmall)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton(onClick = {
                                if (reason.isBlank()) error = "Enter reason above before reversal/refund."
                                else onReverse(sub.id, "reversal", sub.requestedAllocations.sumOf { it.amountPaise } + sub.unallocatedPaise, sub.requestedAllocations, sub.unallocatedPaise, reason.trim())
                            }) { Text("Reverse Full") }
                            OutlinedButton(onClick = {
                                if (reason.isBlank()) error = "Enter reason above before reversal/refund."
                                else onReverse(sub.id, "refund", sub.requestedAllocations.sumOf { it.amountPaise } + sub.unallocatedPaise, sub.requestedAllocations, sub.unallocatedPaise, reason.trim())
                            }) { Text("Refund Full") }
                        }
                    }
                }
            }
        }
    }
}
