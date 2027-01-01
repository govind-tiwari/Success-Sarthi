package com.successsarthi.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.successsarthi.app.SarthiApplication
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.newRecordId
import com.successsarthi.app.data.model.HolidayEvent
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.InlineNoticeBanner
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.rememberSarthiViewModel
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors
import kotlinx.coroutines.launch

private val HolidayKindOptions = listOf(
    "holiday" to "Holiday",
    "exam" to "Exam",
    "event" to "Event",
)

private val HolidayDateRegex = Regex("""^\d{4}-\d{2}-\d{2}$""")

@Composable
fun StaffHolidaysModule(
    snapshot: ErpSnapshot,
    canWrite: Boolean,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = remember(context) { (context.applicationContext as? SarthiApplication)?.container?.repository }
    val vm = rememberSarthiViewModel()
    val vmState = vm?.uiState?.collectAsState()?.value

    var kindFilter by remember { mutableStateOf("all") }
    var feedback by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    var showFormDialog by remember { mutableStateOf(false) }
    var editingHoliday by remember { mutableStateOf<HolidayEvent?>(null) }
    var pendingDelete by remember { mutableStateOf<HolidayEvent?>(null) }

    var formTitle by remember { mutableStateOf("") }
    var formDate by remember { mutableStateOf("") }
    var formKind by remember { mutableStateOf("holiday") }
    var formError by remember { mutableStateOf<String?>(null) }
    var titleError by remember { mutableStateOf<String?>(null) }
    var dateError by remember { mutableStateOf<String?>(null) }
    var isSaving by remember { mutableStateOf(false) }

    val sortedHolidays = remember(snapshot.holidays, kindFilter) {
        snapshot.holidays
            .filter { kindFilter == "all" || it.kind.equals(kindFilter, ignoreCase = true) }
            .sortedBy { it.date }
    }

    fun openCreateDialog() {
        editingHoliday = null
        formTitle = ""
        formDate = ""
        formKind = "holiday"
        formError = null
        showFormDialog = true
    }

    fun openEditDialog(event: HolidayEvent) {
        editingHoliday = event
        formTitle = event.title
        formDate = event.date
        formKind = event.kind.ifBlank { "holiday" }
        formError = null
        showFormDialog = true
    }

    fun saveHoliday() {
        if (vmState?.previewRole != null) {
            formError = "Role preview is read-only. Exit role preview to make changes as Owner."
            return
        }
        val cleanTitle = formTitle.trim()
        val cleanDate = formDate.trim()
        titleError = if (cleanTitle.isEmpty()) "Event title is required." else null
        val dateValid = if (HolidayDateRegex.matches(cleanDate)) {
            val parts = cleanDate.split("-")
            val y = parts[0].toIntOrNull() ?: 0
            val m = parts[1].toIntOrNull() ?: 0
            val d = parts[2].toIntOrNull() ?: 0
            val maxDay = when (m) {
                1, 3, 5, 7, 8, 10, 12 -> 31
                4, 6, 9, 11 -> 30
                2 -> if ((y % 4 == 0 && y % 100 != 0) || y % 400 == 0) 29 else 28
                else -> 0
            }
            m in 1..12 && d in 1..maxDay
        } else false
        dateError = when {
            cleanDate.isEmpty() -> "Date is required (YYYY-MM-DD)."
            !HolidayDateRegex.matches(cleanDate) -> "Use YYYY-MM-DD format (e.g. 2027-01-26)."
            !dateValid -> "Enter a valid calendar date."
            else -> null
        }
        if (titleError != null || dateError != null) {
            formError = "Please fix the highlighted fields."
            return
        }
        val token = vmState?.staffSession?.idToken
        if (repo == null || token.isNullOrBlank()) {
            formError = "Sign in required to save calendar events."
            return
        }
        val record = HolidayEvent(
            id = editingHoliday?.id?.takeIf { it.isNotBlank() } ?: newRecordId("hol"),
            title = cleanTitle,
            date = cleanDate,
            kind = formKind,
        )
        scope.launch {
            isSaving = true
            formError = null
            feedback = null
            try {
                repo.upsertRecords(token, "holidays", listOf(record), HolidayEvent.serializer())
                val actionLabel = if (editingHoliday == null) "Added" else "Updated"
                feedback = "$actionLabel \"${record.title}\"." to false
                showFormDialog = false
                editingHoliday = null
                vm?.refreshStaffWorkspace(token)
            } catch (e: Exception) {
                formError = e.message ?: "Failed to save calendar event."
            } finally {
                isSaving = false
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
                    text = "School Calendar (${snapshot.holidays.size})",
                    style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                    color = SarthiColors.Navy,
                )
                Text(
                    text = "Holidays, exam schedules, and campus events",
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
                    Text("Add Event")
                }
            }
        }

        feedback?.let { (msg, isError) ->
            InlineNoticeBanner(message = msg, isSuccess = !isError, isError = isError)
        }

        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val filterOptions = listOf("all" to "All") + HolidayKindOptions
            items(filterOptions, key = { it.first }) { (key, label) ->
                FilterChip(
                    selected = kindFilter == key,
                    onClick = { kindFilter = key },
                    label = { Text(label) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = SarthiColors.Navy,
                        selectedLabelColor = Color.White,
                    ),
                )
            }
        }

        if (sortedHolidays.isEmpty()) {
            EmptyStateCard(
                icon = Icons.Outlined.CalendarMonth,
                title = if (kindFilter == "all") "No Calendar Events" else "No Matching Events",
                message = if (kindFilter == "all") {
                    "School holidays, exam dates, and campus events will appear here."
                } else {
                    "No ${kindFilter.replace('_', ' ')} entries are scheduled yet."
                },
            )
        } else {
            sortedHolidays.forEach { event ->
                val kind = event.kind.lowercase()
                val (pillBg, pillFg) = when (kind) {
                    "exam" -> SarthiColors.DangerBg to SarthiColors.DangerText
                    "event" -> SarthiColors.SuccessBg to SarthiColors.SuccessText
                    else -> SarthiColors.GoldSoft to SarthiColors.GoldDark
                }
                val isDeleting = "holidays_del_${event.id}" in (vmState?.busyKeys ?: emptySet())
                Surface(
                    color = SarthiColors.SurfaceWhite,
                    shape = MaterialTheme.shapes.medium,
                    border = BorderStroke(1.dp, SarthiColors.Border),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(
                            modifier = Modifier
                                .weight(1f)
                                .padding(end = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(
                                text = event.title,
                                style = MaterialTheme.typography.labelLarge,
                                color = SarthiColors.Ink,
                            )
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = event.date,
                                    style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                    color = SarthiColors.InkSubtle,
                                )
                                StatusPill(
                                    text = kind.ifBlank { "holiday" }.uppercase(),
                                    containerColor = pillBg,
                                    contentColor = pillFg,
                                )
                            }
                        }
                        if (canWrite) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconButton(
                                    onClick = { openEditDialog(event) },
                                    enabled = !isDeleting,
                                    modifier = Modifier.size(40.dp),
                                ) {
                                    Icon(
                                        Icons.Outlined.Edit,
                                        contentDescription = "Edit ${event.title}",
                                        tint = SarthiColors.Navy,
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                                IconButton(
                                    onClick = { pendingDelete = event },
                                    enabled = !isDeleting,
                                    modifier = Modifier.size(40.dp),
                                ) {
                                    Icon(
                                        Icons.Outlined.Delete,
                                        contentDescription = "Delete ${event.title}",
                                        tint = SarthiColors.DangerText,
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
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
                    editingHoliday = null
                }
            },
            title = {
                Text(
                    text = if (editingHoliday == null) "Add Holiday / Event" else "Edit Holiday / Event",
                    color = SarthiColors.Navy,
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = formTitle,
                        onValueChange = {
                            formTitle = it
                            titleError = null
                            formError = null
                        },
                        label = { Text("Event Title") },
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
                        value = formDate,
                        onValueChange = {
                            formDate = it
                            dateError = null
                            formError = null
                        },
                        label = { Text("Date (YYYY-MM-DD)") },
                        placeholder = { Text("2027-01-26") },
                        isError = dateError != null,
                        supportingText = dateError?.let { msg -> { Text(msg, color = SarthiColors.DangerText) } },
                        singleLine = true,
                        enabled = !isSaving,
                        textStyle = MaterialTheme.typography.bodyMedium.copy(fontFamily = JetBrainsMonoFont),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = "Category",
                            style = MaterialTheme.typography.labelMedium,
                            color = SarthiColors.InkMuted,
                        )
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(HolidayKindOptions, key = { it.first }) { (key, label) ->
                                FilterChip(
                                    selected = formKind == key,
                                    onClick = { if (!isSaving) formKind = key },
                                    label = { Text(label) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = SarthiColors.Navy,
                                        selectedLabelColor = Color.White,
                                    ),
                                )
                            }
                        }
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
                    onClick = { saveHoliday() },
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
                        Text(if (editingHoliday == null) "Add Event" else "Save Event")
                    }
                }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        showFormDialog = false
                        editingHoliday = null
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
            title = { Text("Delete calendar event?", color = SarthiColors.Navy) },
            text = {
                Text(
                    "Remove \"${target.title}\" (${target.date}) permanently from the school calendar? This cannot be undone.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = SarthiColors.InkMuted,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        pendingDelete = null
                        vm?.deleteCollectionRecord("holidays", target.id, target.title) { ok, err ->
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
