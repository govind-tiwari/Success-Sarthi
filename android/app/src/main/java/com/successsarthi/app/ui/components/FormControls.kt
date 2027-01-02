package com.successsarthi.app.ui.components

import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimeInput
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * Shared premium form controls.
 *
 * Storage contracts are unchanged: dates are ISO `yyyy-MM-dd`, date-times are
 * `yyyy-MM-dd HH:mm` (24-hour), and numeric fields keep the raw text the user
 * typed so an empty field stays empty instead of snapping to `0`. Callers use
 * [parseOptionalInt] / [parseOptionalDouble] / [parseOptionalLong] and decide
 * what blank means (usually: keep the existing value, or omit the line item);
 * an explicitly typed `0` still parses to zero.
 */

// ---------------------------------------------------------------------------
// Numeric helpers
// ---------------------------------------------------------------------------

/** Blank/invalid text -> null (never silently 0). Typed "0" -> 0. */
fun String.parseOptionalInt(): Int? = trim().takeIf { it.isNotEmpty() }?.toIntOrNull()

/** Blank/invalid text -> null (never silently 0.0). Typed "0" -> 0.0. */
fun String.parseOptionalDouble(): Double? = trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()

/** Blank/invalid text -> null (never silently 0). Typed "0" -> 0. */
fun String.parseOptionalLong(): Long? = trim().takeIf { it.isNotEmpty() }?.toLongOrNull()

/**
 * Text for editing a stored number. A stored 0 is shown blank when
 * [zeroAsEmpty] is true (the common "not set yet" case); the save path must
 * then treat blank as "keep existing" so intentional zeros survive. Whole
 * doubles render without a trailing ".0".
 */
fun numericTextOrEmpty(value: Double, zeroAsEmpty: Boolean = true): String = when {
    value == 0.0 && zeroAsEmpty -> ""
    value % 1.0 == 0.0 -> value.toLong().toString()
    else -> value.toString()
}

fun numericTextOrEmpty(value: Int, zeroAsEmpty: Boolean = true): String =
    if (value == 0 && zeroAsEmpty) "" else value.toString()

/** Keeps only characters that can form a (partial) number while typing. */
private fun sanitizeNumericInput(
    raw: String,
    decimal: Boolean,
    allowNegative: Boolean,
    maxDecimalPlaces: Int,
): String {
    val out = StringBuilder()
    var dotSeen = false
    var decimals = 0
    raw.forEachIndexed { index, ch ->
        when {
            ch.isDigit() -> {
                if (dotSeen) {
                    if (decimals < maxDecimalPlaces) {
                        out.append(ch)
                        decimals++
                    }
                } else {
                    out.append(ch)
                }
            }
            ch == '.' && decimal && !dotSeen -> {
                if (out.isEmpty() || out.toString() == "-") out.append('0')
                out.append('.')
                dotSeen = true
            }
            ch == '-' && allowNegative && index == 0 && out.isEmpty() -> out.append('-')
        }
    }
    return out.toString()
}

/**
 * Numeric text field that preserves the empty string while typing/clearing.
 * Validation (required, min/max) is shown inline; the value is never coerced
 * to 0 by this component.
 */
@Composable
fun SarthiNumericField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    decimal: Boolean = false,
    allowNegative: Boolean = false,
    maxDecimalPlaces: Int = 2,
    required: Boolean = false,
    showRequiredError: Boolean = false,
    minValue: Double? = null,
    maxValue: Double? = null,
    supportingText: String? = null,
    errorText: String? = null,
    placeholder: String? = null,
    prefixText: String? = null,
    enabled: Boolean = true,
    imeAction: ImeAction = ImeAction.Next,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    val parsed = value.parseOptionalDouble()
    val rangeError = when {
        value.isBlank() -> null
        parsed == null -> "Enter a valid number"
        minValue != null && parsed < minValue -> "Must be at least ${numericTextOrEmpty(minValue, zeroAsEmpty = false)}"
        maxValue != null && parsed > maxValue -> "Must be at most ${numericTextOrEmpty(maxValue, zeroAsEmpty = false)}"
        else -> null
    }
    val shownError = errorText
        ?: rangeError
        ?: if (required && showRequiredError && value.isBlank()) "This field is required" else null
    OutlinedTextField(
        value = value,
        onValueChange = { onValueChange(sanitizeNumericInput(it, decimal, allowNegative, maxDecimalPlaces)) },
        label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        placeholder = placeholder?.let { { Text(it) } },
        prefix = prefixText?.let { { Text(it) } },
        supportingText = when {
            shownError != null -> {
                { Text(shownError, color = SarthiColors.DangerText) }
            }
            supportingText != null -> {
                { Text(supportingText) }
            }
            else -> null
        },
        isError = shownError != null,
        singleLine = true,
        enabled = enabled,
        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
        keyboardOptions = KeyboardOptions(
            keyboardType = if (decimal) KeyboardType.Decimal else KeyboardType.Number,
            imeAction = imeAction,
        ),
        keyboardActions = keyboardActions,
        modifier = modifier.heightIn(min = 56.dp),
    )
}

// ---------------------------------------------------------------------------
// Date / date-time helpers (java.util only: minSdk 24 has no java.time)
// ---------------------------------------------------------------------------

private val isoDateRegex = Regex("""^\d{4}-\d{2}-\d{2}$""")
private val isoDateTimeRegex = Regex("""^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$""")

private fun strictParse(pattern: String, value: String, zone: TimeZone): Long? {
    val format = SimpleDateFormat(pattern, Locale.US).apply {
        isLenient = false
        timeZone = zone
    }
    val pos = ParsePosition(0)
    val date = format.parse(value, pos) ?: return null
    return if (pos.index == value.length) date.time else null
}

/** UTC midnight millis for a valid ISO date, or null. DatePicker works in UTC. */
private fun isoDateToUtcMillis(value: String): Long? {
    val clean = value.trim()
    if (!isoDateRegex.matches(clean)) return null
    return strictParse("yyyy-MM-dd", clean, TimeZone.getTimeZone("UTC"))
}

private fun utcMillisToIsoDate(millis: Long): String =
    SimpleDateFormat("yyyy-MM-dd", Locale.US)
        .apply { timeZone = TimeZone.getTimeZone("UTC") }
        .format(millis)

private fun todayIsoDate(): String =
    SimpleDateFormat("yyyy-MM-dd", Locale.US)
        .apply { timeZone = TimeZone.getTimeZone("Asia/Kolkata") }
        .format(Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata")).time)

private fun friendlyDate(iso: String): String? {
    val millis = isoDateToUtcMillis(iso) ?: return null
    return SimpleDateFormat("EEE, d MMM yyyy", Locale.getDefault())
        .apply { timeZone = TimeZone.getTimeZone("UTC") }
        .format(millis)
}

/** True when [value] is blank or a real calendar date in yyyy-MM-dd form. */
fun isValidIsoDateOrBlank(value: String): Boolean =
    value.isBlank() || isoDateToUtcMillis(value) != null

/** True when [value] is blank or a real yyyy-MM-dd HH:mm date-time. */
fun isValidIsoDateTimeOrBlank(value: String): Boolean {
    val clean = value.trim()
    if (clean.isEmpty()) return true
    if (!isoDateTimeRegex.matches(clean)) return false
    val normalized = clean.replace('T', ' ')
    val pattern = if (normalized.length > 16) "yyyy-MM-dd HH:mm:ss" else "yyyy-MM-dd HH:mm"
    return strictParse(pattern, normalized, TimeZone.getDefault()) != null
}

@OptIn(ExperimentalMaterial3Api::class)
private fun selectableDatesBetween(minIso: String?, maxIso: String?): SelectableDates {
    val minMillis = minIso?.let { isoDateToUtcMillis(it) }
    val maxMillis = maxIso?.let { isoDateToUtcMillis(it) }
    return object : SelectableDates {
        override fun isSelectableDate(utcTimeMillis: Long): Boolean =
            (minMillis == null || utcTimeMillis >= minMillis) &&
                (maxMillis == null || utcTimeMillis <= maxMillis)

        override fun isSelectableYear(year: Int): Boolean {
            val minYear = minIso?.take(4)?.toIntOrNull()
            val maxYear = maxIso?.take(4)?.toIntOrNull()
            return (minYear == null || year >= minYear) && (maxYear == null || year <= maxYear)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SarthiDatePickerDialog(
    initialIso: String,
    minIso: String?,
    maxIso: String?,
    clearable: Boolean,
    onDismiss: () -> Unit,
    onPick: (String) -> Unit,
    onClear: () -> Unit,
) {
    val today = todayIsoDate()
    val initialMillis = isoDateToUtcMillis(initialIso)
        ?: isoDateToUtcMillis(today)
        ?: System.currentTimeMillis()
    val state = rememberDatePickerState(
        initialSelectedDateMillis = initialMillis,
        initialDisplayedMonthMillis = initialMillis,
        selectableDates = selectableDatesBetween(minIso, maxIso),
    )
    val todaySelectable = selectableDatesBetween(minIso, maxIso)
        .isSelectableDate(isoDateToUtcMillis(today) ?: 0L)
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(
                onClick = {
                    val picked = state.selectedDateMillis
                    if (picked != null) onPick(utcMillisToIsoDate(picked)) else onDismiss()
                },
            ) { Text("Done") }
        },
        dismissButton = {
            Row {
                if (clearable) {
                    TextButton(onClick = onClear) { Text("Clear") }
                }
                if (todaySelectable) {
                    TextButton(
                        onClick = { state.selectedDateMillis = isoDateToUtcMillis(today) },
                    ) { Text("Today") }
                }
                TextButton(onClick = onDismiss) { Text("Cancel") }
            }
        },
    ) {
        // showModeToggle gives the built-in manual (typed) input mode.
        DatePicker(state = state, showModeToggle = true)
    }
}

/**
 * Date field storing ISO `yyyy-MM-dd`. The text stays manually editable (for
 * fast typing / pasting) and the calendar button opens the Material 3 picker
 * with typed-input mode, Today and (when optional) Clear. Invalid typed dates
 * are flagged inline instead of being silently reformatted.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SarthiDateField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    enabled: Boolean = true,
    minDate: String? = null,
    maxDate: String? = null,
    supportingText: String? = null,
    errorText: String? = null,
    placeholder: String = "YYYY-MM-DD",
    imeAction: ImeAction = ImeAction.Next,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    var pickerOpen by remember { mutableStateOf(false) }
    val invalid = value.isNotBlank() && isoDateToUtcMillis(value) == null
    val outOfRange = !invalid && value.isNotBlank() &&
        ((minDate != null && value.trim() < minDate) || (maxDate != null && value.trim() > maxDate))
    val shownError = errorText ?: when {
        invalid -> "Use a real date in YYYY-MM-DD format"
        outOfRange -> "Date is outside the allowed range"
        else -> null
    }
    val friendly = if (!invalid) friendlyDate(value) else null
    OutlinedTextField(
        value = value,
        onValueChange = { onValueChange(it.trim()) },
        label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        placeholder = { Text(placeholder) },
        supportingText = when {
            shownError != null -> {
                { Text(shownError, color = SarthiColors.DangerText) }
            }
            supportingText != null -> {
                { Text(supportingText) }
            }
            friendly != null -> {
                { Text(friendly) }
            }
            else -> null
        },
        isError = shownError != null,
        singleLine = true,
        enabled = enabled,
        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = imeAction),
        keyboardActions = keyboardActions,
        trailingIcon = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (!required && value.isNotBlank()) {
                    IconButton(
                        onClick = { onValueChange("") },
                        enabled = enabled,
                        modifier = Modifier.size(48.dp),
                    ) {
                        Icon(Icons.Outlined.Close, contentDescription = "Clear date", tint = SarthiColors.InkSubtle)
                    }
                }
                IconButton(
                    onClick = { pickerOpen = true },
                    enabled = enabled,
                    modifier = Modifier.size(48.dp),
                ) {
                    Icon(Icons.Outlined.CalendarMonth, contentDescription = "Pick date", tint = SarthiColors.Navy)
                }
            }
        },
        modifier = modifier.heightIn(min = 56.dp),
    )
    if (pickerOpen) {
        SarthiDatePickerDialog(
            initialIso = value,
            minIso = minDate,
            maxIso = maxDate,
            clearable = !required,
            onDismiss = { pickerOpen = false },
            onPick = {
                onValueChange(it)
                pickerOpen = false
            },
            onClear = {
                onValueChange("")
                pickerOpen = false
            },
        )
    }
}

/**
 * Month field storing ISO `yyyy-MM`, with the same Material 3 calendar used
 * by website month fields. Picking any day stores that calendar month only.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SarthiMonthField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    enabled: Boolean = true,
    minMonth: String? = null,
    maxMonth: String? = null,
    supportingText: String? = null,
    errorText: String? = null,
    imeAction: ImeAction = ImeAction.Next,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    var pickerOpen by remember { mutableStateOf(false) }
    val clean = value.trim()
    val validMonth = clean.matches(Regex("""^\d{4}-(0[1-9]|1[0-2])$"""))
    val invalid = clean.isNotBlank() && !validMonth
    val outOfRange = validMonth &&
        ((minMonth != null && clean < minMonth) || (maxMonth != null && clean > maxMonth))
    val shownError = errorText ?: when {
        invalid -> "Use a real month in YYYY-MM format"
        outOfRange -> "Month is outside the allowed range"
        else -> null
    }
    val friendly = if (validMonth) {
        friendlyDate("$clean-01")?.substringAfter(", ")?.substringAfter(" ")
    } else null
    OutlinedTextField(
        value = value,
        onValueChange = { onValueChange(it.trim()) },
        label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        placeholder = { Text("YYYY-MM") },
        supportingText = when {
            shownError != null -> ({ Text(shownError, color = SarthiColors.DangerText) })
            supportingText != null -> ({ Text(supportingText) })
            friendly != null -> ({ Text(friendly) })
            else -> null
        },
        isError = shownError != null,
        singleLine = true,
        enabled = enabled,
        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = imeAction),
        keyboardActions = keyboardActions,
        trailingIcon = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (!required && value.isNotBlank()) {
                    IconButton(
                        onClick = { onValueChange("") },
                        enabled = enabled,
                        modifier = Modifier.size(48.dp),
                    ) {
                        Icon(Icons.Outlined.Close, contentDescription = "Clear month", tint = SarthiColors.InkSubtle)
                    }
                }
                IconButton(
                    onClick = { pickerOpen = true },
                    enabled = enabled,
                    modifier = Modifier.size(48.dp),
                ) {
                    Icon(Icons.Outlined.CalendarMonth, contentDescription = "Pick month", tint = SarthiColors.Navy)
                }
            }
        },
        modifier = modifier.heightIn(min = 56.dp),
    )
    if (pickerOpen) {
        SarthiDatePickerDialog(
            initialIso = if (validMonth) "$clean-01" else "",
            minIso = minMonth?.let { "$it-01" },
            maxIso = maxMonth?.let { "$it-28" },
            clearable = !required,
            onDismiss = { pickerOpen = false },
            onPick = {
                onValueChange(it.take(7))
                pickerOpen = false
            },
            onClear = {
                onValueChange("")
                pickerOpen = false
            },
        )
    }
}

/**
 * Date-time field storing `yyyy-MM-dd HH:mm` (24-hour), matching the existing
 * notice-schedule format. Picker flow: date (with typed-input mode) then time
 * (dial or typed input). With [allowFreeText] the stored text may also be a
 * free-form slot (e.g. "Monday, Period 2"): it is shown and kept as typed, and
 * only replaced when the user picks a date/time from the calendar button.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SarthiDateTimeField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    enabled: Boolean = true,
    minDate: String? = null,
    maxDate: String? = null,
    allowFreeText: Boolean = false,
    supportingText: String? = null,
    errorText: String? = null,
    placeholder: String = "YYYY-MM-DD HH:mm",
    imeAction: ImeAction = ImeAction.Done,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    var datePickerOpen by remember { mutableStateOf(false) }
    var pendingDate by remember { mutableStateOf<String?>(null) }
    val isDateTime = isValidIsoDateTimeOrBlank(value) && value.isNotBlank()
    val isDateOnly = isoDateToUtcMillis(value) != null
    val invalid = value.isNotBlank() && !isDateTime && !isDateOnly && !allowFreeText
    val shownError = errorText ?: if (invalid) "Use YYYY-MM-DD HH:mm (24-hour)" else null
    val autoSupport = when {
        supportingText != null -> supportingText
        allowFreeText && value.isNotBlank() && !isDateTime && !isDateOnly ->
            "Saved slot text is kept as-is. Tap the calendar to replace it with a date & time."
        isDateTime || isDateOnly -> friendlyDate(value.trim().take(10))
        else -> "Format: yyyy-MM-dd HH:mm (24-hour)"
    }
    OutlinedTextField(
        value = value,
        onValueChange = { onValueChange(if (allowFreeText) it else it.trim()) },
        label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        placeholder = { Text(placeholder) },
        supportingText = when {
            shownError != null -> {
                { Text(shownError, color = SarthiColors.DangerText) }
            }
            autoSupport != null -> {
                { Text(autoSupport) }
            }
            else -> null
        },
        isError = shownError != null,
        singleLine = true,
        enabled = enabled,
        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
        keyboardOptions = KeyboardOptions(
            keyboardType = if (allowFreeText) KeyboardType.Text else KeyboardType.Number,
            imeAction = imeAction,
        ),
        keyboardActions = keyboardActions,
        trailingIcon = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (!required && value.isNotBlank()) {
                    IconButton(
                        onClick = { onValueChange("") },
                        enabled = enabled,
                        modifier = Modifier.size(48.dp),
                    ) {
                        Icon(Icons.Outlined.Close, contentDescription = "Clear date and time", tint = SarthiColors.InkSubtle)
                    }
                }
                IconButton(
                    onClick = { datePickerOpen = true },
                    enabled = enabled,
                    modifier = Modifier.size(48.dp),
                ) {
                    Icon(Icons.Outlined.CalendarMonth, contentDescription = "Pick date and time", tint = SarthiColors.Navy)
                }
            }
        },
        modifier = modifier.heightIn(min = 56.dp),
    )
    if (datePickerOpen) {
        SarthiDatePickerDialog(
            initialIso = value.trim().take(10),
            minIso = minDate,
            maxIso = maxDate,
            clearable = !required,
            onDismiss = { datePickerOpen = false },
            onPick = { picked ->
                pendingDate = picked
                datePickerOpen = false
            },
            onClear = {
                onValueChange("")
                datePickerOpen = false
            },
        )
    }
    pendingDate?.let { datePart ->
        val existingTime = value.trim().substringAfter(' ', "").substringAfter('T', "")
        val initialHour = existingTime.take(2).toIntOrNull()?.coerceIn(0, 23)
            ?: Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
        val initialMinute = existingTime.drop(3).take(2).toIntOrNull()?.coerceIn(0, 59)
            ?: Calendar.getInstance().get(Calendar.MINUTE)
        val timeState = rememberTimePickerState(
            initialHour = initialHour,
            initialMinute = initialMinute,
            is24Hour = true,
        )
        var typedInput by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { pendingDate = null },
            title = { Text("Pick time", color = SarthiColors.Navy) },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        friendlyDate(datePart) ?: datePart,
                        style = MaterialTheme.typography.bodyMedium,
                        color = SarthiColors.InkMuted,
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    if (typedInput) {
                        TimeInput(state = timeState)
                    } else {
                        TimePicker(state = timeState)
                    }
                    TextButton(onClick = { typedInput = !typedInput }) {
                        Icon(
                            Icons.Outlined.Schedule,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp),
                        )
                        Spacer(modifier = Modifier.size(6.dp))
                        Text(if (typedInput) "Use clock dial" else "Type time instead")
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val hh = timeState.hour.toString().padStart(2, '0')
                        val mm = timeState.minute.toString().padStart(2, '0')
                        onValueChange("$datePart $hh:$mm")
                        pendingDate = null
                    },
                ) { Text("Done") }
            },
            dismissButton = {
                TextButton(onClick = { pendingDate = null }) { Text("Cancel") }
            },
        )
    }
}

// ---------------------------------------------------------------------------
// Searchable selector (bottom sheet) for long lists
// ---------------------------------------------------------------------------

/**
 * Selector with a searchable bottom sheet, for long lists (students, classes,
 * staff). Same (value, label) option contract as [SarthiDropdown]; short lists
 * should keep using the dropdown.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SarthiSearchableSelector(
    label: String,
    selectedValue: String,
    options: List<Pair<String, String>>,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    placeholder: String = "Select...",
    searchPlaceholder: String = "Search...",
) {
    var sheetOpen by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    val displayLabel = remember(selectedValue, options) {
        options.firstOrNull { it.first == selectedValue }?.second
            ?: selectedValue.ifBlank { placeholder }
    }
    Box(modifier = modifier) {
        OutlinedTextField(
            value = displayLabel,
            onValueChange = {},
            readOnly = true,
            enabled = enabled,
            singleLine = true,
            label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            trailingIcon = {
                Icon(
                    Icons.Outlined.ExpandMore,
                    contentDescription = "Open $label list",
                    tint = SarthiColors.InkMuted,
                )
            },
            modifier = Modifier.fillMaxWidth(),
        )
        // Transparent tap target over the read-only field (48dp+ tall).
        Box(
            modifier = Modifier
                .matchParentSize()
                .clip(RoundedCornerShape(8.dp))
                .clickable(enabled = enabled, onClickLabel = "Select $label") {
                    query = ""
                    sheetOpen = true
                },
        )
    }
    if (sheetOpen) {
        val filtered = remember(query, options) {
            val q = query.trim().lowercase()
            if (q.isEmpty()) options
            else options.filter { (value, text) ->
                text.lowercase().contains(q) || value.lowercase().contains(q)
            }
        }
        ModalBottomSheet(
            onDismissRequest = { sheetOpen = false },
            sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    label,
                    style = MaterialTheme.typography.titleMedium,
                    color = SarthiColors.Navy,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text(searchPlaceholder) },
                    leadingIcon = {
                        Icon(Icons.Outlined.Search, contentDescription = null, tint = SarthiColors.InkSubtle)
                    },
                    trailingIcon = if (query.isNotEmpty()) {
                        {
                            IconButton(onClick = { query = "" }, modifier = Modifier.size(48.dp)) {
                                Icon(Icons.Outlined.Close, contentDescription = "Clear search", tint = SarthiColors.InkSubtle)
                            }
                        }
                    } else {
                        null
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "${filtered.size} of ${options.size}",
                    style = MaterialTheme.typography.labelSmall,
                    color = SarthiColors.InkSubtle,
                )
                if (filtered.isEmpty()) {
                    Text(
                        if (options.isEmpty()) "No options available" else "No matches for \"$query\"",
                        style = MaterialTheme.typography.bodyMedium,
                        color = SarthiColors.InkMuted,
                        modifier = Modifier.padding(vertical = 16.dp),
                    )
                } else {
                    LazyColumn(modifier = Modifier.heightIn(max = 420.dp)) {
                        items(filtered, key = { it.first + "|" + it.second }) { (value, text) ->
                            val selected = value == selectedValue
                            Surface(
                                color = if (selected) SarthiColors.GoldSoft else SarthiColors.SurfaceWhite,
                                shape = RoundedCornerShape(8.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .heightIn(min = 52.dp)
                                        .clickable {
                                            onSelect(value)
                                            sheetOpen = false
                                        }
                                        .padding(horizontal = 12.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    Text(
                                        text = text,
                                        style = MaterialTheme.typography.bodyLarge,
                                        color = SarthiColors.Ink,
                                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    if (selected) {
                                        Icon(
                                            Icons.Outlined.Check,
                                            contentDescription = "Selected",
                                            tint = SarthiColors.GoldDark,
                                            modifier = Modifier.size(20.dp),
                                        )
                                    }
                                }
                            }
                            HorizontalDivider(color = SarthiColors.Border)
                        }
                    }
                }
            }
        }
    }
}

/**
 * Time-only field storing `HH:mm` (24-hour), e.g. attendance cutoff.
 * Manually editable with a Material 3 time picker (dial or typed input).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SarthiTimeField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    enabled: Boolean = true,
    supportingText: String? = null,
    errorText: String? = null,
    imeAction: ImeAction = ImeAction.Next,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    var pickerOpen by remember { mutableStateOf(false) }
    val clean = value.trim()
    val parts = clean.split(":")
    val valid = clean.isEmpty() || (parts.size == 2 &&
        parts[0].length == 2 && parts[1].length == 2 &&
        (parts[0].toIntOrNull() ?: -1) in 0..23 &&
        (parts[1].toIntOrNull() ?: -1) in 0..59)
    val shownError = errorText ?: if (!valid) "Use HH:mm (24-hour), e.g. 09:30" else null
    OutlinedTextField(
        value = value,
        onValueChange = { onValueChange(it.trim()) },
        label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        placeholder = { Text("HH:mm") },
        supportingText = when {
            shownError != null -> {
                { Text(shownError, color = SarthiColors.DangerText) }
            }
            supportingText != null -> {
                { Text(supportingText) }
            }
            else -> null
        },
        isError = shownError != null,
        singleLine = true,
        enabled = enabled,
        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = imeAction),
        keyboardActions = keyboardActions,
        trailingIcon = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (!required && value.isNotBlank()) {
                    IconButton(
                        onClick = { onValueChange("") },
                        enabled = enabled,
                        modifier = Modifier.size(48.dp),
                    ) {
                        Icon(Icons.Outlined.Close, contentDescription = "Clear time", tint = SarthiColors.InkSubtle)
                    }
                }
                IconButton(
                    onClick = { pickerOpen = true },
                    enabled = enabled,
                    modifier = Modifier.size(48.dp),
                ) {
                    Icon(Icons.Outlined.Schedule, contentDescription = "Pick time", tint = SarthiColors.Navy)
                }
            }
        },
        modifier = modifier.heightIn(min = 56.dp),
    )
    if (pickerOpen) {
        val timeState = rememberTimePickerState(
            initialHour = parts.getOrNull(0)?.toIntOrNull()?.coerceIn(0, 23)
                ?: Calendar.getInstance().get(Calendar.HOUR_OF_DAY),
            initialMinute = parts.getOrNull(1)?.toIntOrNull()?.coerceIn(0, 59)
                ?: Calendar.getInstance().get(Calendar.MINUTE),
            is24Hour = true,
        )
        var typedInput by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { pickerOpen = false },
            title = { Text(label, color = SarthiColors.Navy) },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    if (typedInput) {
                        TimeInput(state = timeState)
                    } else {
                        TimePicker(state = timeState)
                    }
                    TextButton(onClick = { typedInput = !typedInput }) {
                        Text(if (typedInput) "Use clock dial" else "Type time instead")
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val hh = timeState.hour.toString().padStart(2, '0')
                        val mm = timeState.minute.toString().padStart(2, '0')
                        onValueChange("$hh:$mm")
                        pickerOpen = false
                    },
                ) { Text("Done") }
            },
            dismissButton = {
                Row {
                    TextButton(
                        onClick = {
                            val now = Calendar.getInstance()
                            val hh = now.get(Calendar.HOUR_OF_DAY).toString().padStart(2, '0')
                            val mm = now.get(Calendar.MINUTE).toString().padStart(2, '0')
                            onValueChange("$hh:$mm")
                            pickerOpen = false
                        },
                    ) { Text("Now") }
                    TextButton(onClick = { pickerOpen = false }) { Text("Cancel") }
                }
            },
        )
    }
}

val SarthiPhoneCountries = listOf("+91", "+971", "+1", "+44")

fun splitSarthiPhone(value: String): Pair<String, String> {
    var clean = value.trim().replace(Regex("[\\s().-]"), "")
    if (clean.startsWith("00")) clean = "+" + clean.drop(2)
    val code = SarthiPhoneCountries.sortedByDescending { it.length }
        .firstOrNull { clean.startsWith(it) }
    if (code != null) {
        val expected = if (code == "+971") 9 else 10
        var national = clean.removePrefix(code).filter { it.isDigit() }
        val codeDigits = code.drop(1)
        if (national.length == expected + codeDigits.length && national.startsWith(codeDigits)) {
            national = national.drop(codeDigits.length)
        }
        if (national.length == expected + 1 && national.startsWith("0")) {
            national = national.drop(1)
        }
        return code to national.take(expected)
    }
    var digits = clean.filter { it.isDigit() }
    if (digits.length == 12 && digits.startsWith("91")) digits = digits.drop(2)
    if (digits.length == 11 && digits.startsWith("0")) digits = digits.drop(1)
    return "+91" to digits.take(10)
}

fun formatSarthiPhone(code: String, national: String): String {
    val digits = national.filter { it.isDigit() }
    if (digits.isEmpty()) return ""
    val grouped = if (code == "+91" && digits.length > 5) "${digits.take(5)} ${digits.drop(5)}" else digits
    return "$code $grouped"
}

fun sarthiPhoneError(value: String, required: Boolean = false): String? {
    if (value.isBlank()) return if (required) "Phone number is required" else null
    val (code, national) = splitSarthiPhone(value)
    val expected = if (code == "+971") 9 else 10
    if (national.length != expected) return "Enter a valid $code phone number"
    if (code == "+91" && national.first() !in '6'..'9') return "Indian mobile numbers start with 6, 7, 8 or 9"
    return null
}

@Composable
fun SarthiPhoneField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    enabled: Boolean = true,
    externalError: String? = null,
    imeAction: ImeAction = ImeAction.Next,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    val (initialCode, national) = splitSarthiPhone(value)
    var countryCode by remember(initialCode) { mutableStateOf(initialCode) }
    var countryMenuOpen by remember { mutableStateOf(false) }
    var touched by remember { mutableStateOf(false) }
    val error = externalError ?: if (touched) sarthiPhoneError(value, required) else null
    Row(modifier = modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
        OutlinedTextField(
            value = countryCode,
            onValueChange = {},
            readOnly = true,
            enabled = enabled,
            label = { Text("Code") },
            singleLine = true,
            trailingIcon = {
                Box {
                    IconButton(
                        onClick = { countryMenuOpen = true },
                        enabled = enabled,
                        modifier = Modifier.size(48.dp),
                    ) { Icon(Icons.Outlined.ExpandMore, contentDescription = "Change country code") }
                    DropdownMenu(
                        expanded = countryMenuOpen,
                        onDismissRequest = { countryMenuOpen = false },
                    ) {
                        SarthiPhoneCountries.forEach { code ->
                            DropdownMenuItem(
                                text = { Text(code) },
                                onClick = {
                                    countryCode = code
                                    countryMenuOpen = false
                                    onValueChange(formatSarthiPhone(code, national))
                                },
                            )
                        }
                    }
                }
            },
            modifier = Modifier.size(width = 112.dp, height = 56.dp),
        )
        OutlinedTextField(
            value = if (countryCode == "+91" && national.length > 5) "${national.take(5)} ${national.drop(5)}" else national,
            onValueChange = {
                touched = true
                val parsed = splitSarthiPhone(it)
                val code = if (it.trim().startsWith("+") || it.trim().startsWith("00")) parsed.first else countryCode
                countryCode = code
                onValueChange(formatSarthiPhone(code, parsed.second))
            },
            label = { Text(label) },
            placeholder = { Text("98765 43210") },
            singleLine = true,
            enabled = enabled,
            isError = error != null,
            supportingText = error?.let { { Text(it, color = SarthiColors.DangerText) } },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = imeAction),
            keyboardActions = keyboardActions,
            modifier = Modifier.weight(1f).heightIn(min = 56.dp),
        )
    }
}
