package com.successsarthi.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudSync
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Nfc
import androidx.compose.material.icons.outlined.PersonAdd
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.successsarthi.app.data.model.AdminConsoleData
import com.successsarthi.app.data.model.AdmissionRecord
import com.successsarthi.app.data.model.AssignableRole
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.SchoolSettings
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.ui.components.EmptyStateCard
import com.successsarthi.app.ui.components.StatusPill
import com.successsarthi.app.ui.components.formatInr
import com.successsarthi.app.ui.state.SarthiUiState
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import com.successsarthi.app.ui.theme.SarthiColors

@Composable
fun PeopleAndAdmissionsModule(
    snapshot: ErpSnapshot,
    canWriteStudents: Boolean,
    canResetPasswords: Boolean,
    onUpdateAdmissionStatus: (AdmissionRecord, String) -> Unit,
    onAddStudent: (name: String, className: String, section: String, guardian: String, phone: String) -> Unit,
    onResetStudentPassword: (StudentRecord) -> Unit,
) {
    var search by remember { mutableStateOf("") }
    var showAddForm by remember { mutableStateOf(false) }
    var newName by remember { mutableStateOf("") }
    var newClass by remember { mutableStateOf("Grade 5") }
    var newSection by remember { mutableStateOf("A") }
    var newGuardian by remember { mutableStateOf("") }
    var newPhone by remember { mutableStateOf("") }

    val filteredStudents = remember(snapshot.students, search) {
        if (search.isBlank()) snapshot.students
        else snapshot.students.filter {
            it.name.contains(search, ignoreCase = true) ||
                it.loginId.contains(search, ignoreCase = true) ||
                it.className.contains(search, ignoreCase = true)
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // Admissions Review
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Admission Enquiries (${snapshot.admissions.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                if (snapshot.admissions.isEmpty()) {
                    Text("No admission enquiries yet.", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                } else {
                    snapshot.admissions.take(10).forEach { adm ->
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("${adm.applicantName} (${adm.targetClass})", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                                    Text("${adm.guardianName} · ${adm.phone}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                                }
                                StatusPill(
                                    adm.status.replaceFirstChar { it.uppercase() },
                                    if (adm.status == "approved") SarthiColors.SuccessBg else SarthiColors.GoldSoft,
                                    if (adm.status == "approved") SarthiColors.SuccessText else SarthiColors.GoldDark,
                                )
                            }
                            if (canWriteStudents && adm.status == "pending") {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = { onUpdateAdmissionStatus(adm, "approved") }) {
                                        Text("Approve")
                                    }
                                    OutlinedButton(onClick = { onUpdateAdmissionStatus(adm, "rejected") }) {
                                        Text("Reject")
                                    }
                                }
                            }
                            HorizontalDivider(color = SarthiColors.Border)
                        }
                    }
                }
            }
        }

        // Student Directory + Quick Add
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
                    Text("Students (${filteredStudents.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    if (canWriteStudents) {
                        OutlinedButton(onClick = { showAddForm = !showAddForm }) {
                            Icon(Icons.Outlined.PersonAdd, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(if (showAddForm) "Close" else "Add")
                        }
                    }
                }

                if (showAddForm) {
                    OutlinedTextField(value = newName, onValueChange = { newName = it }, label = { Text("Student Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(value = newClass, onValueChange = { newClass = it }, label = { Text("Class") }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(value = newSection, onValueChange = { newSection = it }, label = { Text("Section") }, singleLine = true, modifier = Modifier.weight(0.6f))
                    }
                    OutlinedTextField(value = newGuardian, onValueChange = { newGuardian = it }, label = { Text("Guardian Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(
                        value = newPhone,
                        onValueChange = { newPhone = it },
                        label = { Text("Guardian Phone") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Button(
                        onClick = {
                            onAddStudent(newName, newClass, newSection, newGuardian, newPhone)
                            newName = ""; newGuardian = ""; newPhone = ""; showAddForm = false
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                    ) {
                        Text("Allocate ID & Save Student")
                    }
                }

                OutlinedTextField(
                    value = search,
                    onValueChange = { search = it },
                    label = { Text("Search name, ID, or class") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                filteredStudents.take(25).forEach { stu ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(stu.name, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                            Text(
                                "${stu.loginId} · ${stu.className}-${stu.section} · Card ${stu.cardCode}",
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = SarthiColors.InkSubtle,
                            )
                        }
                        if (canResetPasswords) {
                            OutlinedButton(onClick = { onResetStudentPassword(stu) }) {
                                Text("Reset PW")
                            }
                        }
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        }
    }
}

@Composable
fun NfcAttendanceModule(
    snapshot: ErpSnapshot,
    lastScannedCode: String?,
    isProduction: Boolean = false,
    onOpenReaderMode: () -> Unit = {},
    onOpenVirtualCard: () -> Unit = {},
    onRecordTap: (cardCode: String, eventType: String) -> Unit,
) {
    var manualCode by remember(lastScannedCode) { mutableStateOf(lastScannedCode.orEmpty()) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Surface(
            color = SarthiColors.Navy,
            shape = MaterialTheme.shapes.medium,
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.Nfc, contentDescription = null, tint = SarthiColors.Gold, modifier = Modifier.size(22.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("NFC Attendance Console", style = MaterialTheme.typography.titleSmall, color = Color.White)
                }
                Text(
                    text = "Launch dedicated Reader Mode (enableReaderMode) for HCE phones, NTAG213/215/216 NDEF cards, and ISO-DEP smartcards.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color.White.copy(alpha = 0.85f),
                )
                Button(
                    onClick = onOpenReaderMode,
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Gold, contentColor = SarthiColors.Navy),
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text("Launch NFC Reader Mode (Mode A)", fontWeight = FontWeight.SemiBold) }
                if (!isProduction) {
                    OutlinedButton(
                        onClick = onOpenVirtualCard,
                        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.55f)),
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                    ) { Text("Open Virtual Test Card (Mode B / HCE)", color = Color.White) }
                }
            }
        }

        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Quick Manual Tap (uses server Attendance API)", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                OutlinedTextField(
                    value = manualCode,
                    onValueChange = { manualCode = it },
                    label = { Text("Card Credential / Code") },
                    singleLine = true,
                    textStyle = MaterialTheme.typography.bodyLarge.copy(fontFamily = JetBrainsMonoFont),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = { onRecordTap(manualCode, "tap_in") },
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                        modifier = Modifier.weight(1f).height(48.dp),
                    ) { Text("Submit Tap") }
                }
            }
        }

        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Recent Attendance Logs (${snapshot.attendance.size})", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                snapshot.attendance.take(25).forEach { evt ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(evt.personName, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                            Text(
                                "${evt.cardCode} · ${evt.dateKey}",
                                style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont),
                                color = SarthiColors.InkSubtle,
                            )
                        }
                        StatusPill(
                            evt.eventType.replace('_', ' '),
                            if (evt.eventType.startsWith("rejected")) SarthiColors.DangerBg else SarthiColors.SuccessBg,
                            if (evt.eventType.startsWith("rejected")) SarthiColors.DangerText else SarthiColors.SuccessText,
                        )
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        }
    }
}

@Composable
fun BillingModule(
    snapshot: ErpSnapshot,
    canWrite: Boolean,
    onCreateBill: (StudentRecord, label: String, amount: Double, mode: String) -> Unit,
) {
    var selectedStudent by remember(snapshot.students) { mutableStateOf(snapshot.students.firstOrNull()) }
    var billLabel by remember { mutableStateOf("Monthly Tuition Fee") }
    var amountText by remember { mutableStateOf("") }
    var mode by remember { mutableStateOf("upi") }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (canWrite && selectedStudent != null) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Quick Fee Receipt", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(snapshot.students.take(10)) { stu ->
                            FilterChip(
                                selected = selectedStudent?.id == stu.id,
                                onClick = { selectedStudent = stu },
                                label = { Text(stu.name.substringBefore(' ')) },
                            )
                        }
                    }
                    OutlinedTextField(value = billLabel, onValueChange = { billLabel = it }, label = { Text("Item / Fee Label") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(
                        value = amountText,
                        onValueChange = { amountText = it },
                        label = { Text("Amount (₹)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(listOf("upi", "cash", "razorpay", "cheque")) { m ->
                            FilterChip(selected = mode == m, onClick = { mode = m }, label = { Text(m.uppercase()) })
                        }
                    }
                    Button(
                        onClick = {
                            val stu = selectedStudent ?: return@Button
                            onCreateBill(stu, billLabel, amountText.toDoubleOrNull() ?: 0.0, mode)
                            amountText = ""
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                    ) { Text("Record Paid Receipt") }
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
                snapshot.bills.take(25).forEach { b ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("${b.billNumber} · ${b.studentName}", style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                            Text("${b.dateKey} · ${b.paymentMode.uppercase()}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                        }
                        Text(
                            formatInr(b.total),
                            style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont),
                            color = SarthiColors.Navy,
                        )
                    }
                    HorizontalDivider(color = SarthiColors.Border)
                }
            }
        }
    }
}

@Composable
fun AcademicsModule(
    snapshot: ErpSnapshot,
    canWrite: Boolean,
    onPublish: (kind: String, className: String, section: String, subject: String, title: String, slot: String) -> Unit,
) {
    var kind by remember { mutableStateOf("homework") }
    var className by remember { mutableStateOf("Grade 5") }
    var section by remember { mutableStateOf("A") }
    var subject by remember { mutableStateOf("") }
    var title by remember { mutableStateOf("") }
    var slot by remember { mutableStateOf("") }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (canWrite) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Publish Academic Item", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(listOf("homework", "timetable", "exam")) { k ->
                            FilterChip(selected = kind == k, onClick = { kind = k }, label = { Text(k.replaceFirstChar { it.uppercase() }) })
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(value = className, onValueChange = { className = it }, label = { Text("Class") }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(value = section, onValueChange = { section = it }, label = { Text("Sec") }, singleLine = true, modifier = Modifier.weight(0.6f))
                    }
                    OutlinedTextField(value = subject, onValueChange = { subject = it }, label = { Text("Subject") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title / Homework Detail") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = slot, onValueChange = { slot = it }, label = { Text("Date / Time Slot") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Button(
                        onClick = {
                            onPublish(kind, className, section, subject, title, slot)
                            subject = ""; title = ""; slot = ""
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                    ) { Text("Publish to Class") }
                }
            }
        }
        snapshot.academics.take(25).forEach { ac ->
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.fillMaxWidth().padding(14.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        StatusPill(ac.kind.uppercase(), SarthiColors.GoldSoft, SarthiColors.GoldDark)
                        Text("${ac.className}-${ac.section}", style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont), color = SarthiColors.InkSubtle)
                    }
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(ac.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    Text("${ac.subject} · ${ac.dateOrSlot}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                }
            }
        }
    }
}

@Composable
fun NoticesModule(
    snapshot: ErpSnapshot,
    canWrite: Boolean,
    onPublish: (title: String, body: String, audience: String, target: String) -> Unit,
) {
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    var audience by remember { mutableStateOf("everyone") }
    var target by remember { mutableStateOf("") }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (canWrite) {
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Send Notice / Circular", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Notice Title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = body, onValueChange = { body = it }, label = { Text("Message") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(listOf("everyone", "class", "section", "student")) { a ->
                            FilterChip(selected = audience == a, onClick = { audience = a }, label = { Text(a.replaceFirstChar { it.uppercase() }) })
                        }
                    }
                    if (audience != "everyone") {
                        OutlinedTextField(value = target, onValueChange = { target = it }, label = { Text("Target (e.g., Grade 5 or SS-2026-101)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    }
                    Button(
                        onClick = {
                            onPublish(title, body, audience, target)
                            title = ""; body = ""; target = ""
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                    ) { Text("Publish Notice") }
                }
            }
        }
        snapshot.notices.take(25).forEach { n ->
            Surface(
                color = SarthiColors.SurfaceWhite,
                shape = MaterialTheme.shapes.medium,
                border = BorderStroke(1.dp, SarthiColors.Border),
            ) {
                Column(modifier = Modifier.fillMaxWidth().padding(14.dp)) {
                    Text(n.title, style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(n.body, style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkMuted)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text("Audience: ${n.audience} · ${n.scheduledAt}", style = MaterialTheme.typography.labelSmall.copy(fontFamily = JetBrainsMonoFont), color = SarthiColors.InkSubtle)
                }
            }
        }
    }
}

@Composable
fun InventoryModule(snapshot: ErpSnapshot) {
    if (snapshot.inventory.isEmpty()) {
        EmptyStateCard(Icons.Outlined.Inventory2, "No Inventory Items", "Books, uniforms, stationery, and library items appear here.")
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        snapshot.inventory.forEach { item ->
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
                        Text(item.title, style = MaterialTheme.typography.labelLarge, color = SarthiColors.Ink)
                        Text("${item.sku} · ${item.kind.replace('_', ' ')} · Stock ${item.stock}", style = MaterialTheme.typography.bodySmall, color = SarthiColors.InkSubtle)
                    }
                    Text(formatInr(item.price), style = MaterialTheme.typography.titleSmall.copy(fontFamily = JetBrainsMonoFont), color = SarthiColors.Navy)
                }
            }
        }
    }
}

@Composable
fun AdminUsersModule(
    adminConsole: AdminConsoleData?,
    isOwner: Boolean,
    onUpdateUserRole: (targetUserId: String, role: String, approvalStatus: String) -> Unit,
) {
    if (adminConsole == null) {
        EmptyStateCard(Icons.Outlined.Shield, "Admin Console Unavailable", "Pull refresh to load user profiles and role logs from /api/admin/users.")
        return
    }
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
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(AssignableRole.entries) { r ->
                                FilterChip(
                                    selected = u.role.equals(r.wireValue, ignoreCase = true) && u.approvalStatus == "approved",
                                    onClick = { onUpdateUserRole(u.id, r.wireValue, "approved") },
                                    label = { Text(r.wireValue.replaceFirstChar { it.uppercase() }) },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun CloudScopeSettingsModule(
    state: SarthiUiState,
    settings: SchoolSettings,
    onSaveSettings: (SchoolSettings) -> Unit,
    onPingHealth: () -> Unit,
) {
    var schoolName by remember(settings) { mutableStateOf(settings.schoolName) }
    var cutoffTime by remember(settings) { mutableStateOf(settings.cutoffTime) }
    var prefix by remember(settings) { mutableStateOf(settings.studentIdPrefix) }
    var bucket by remember(settings) { mutableStateOf(settings.r2BucketName) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        // Environment & AWS Production Scope Card
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Dual-Environment Architecture", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                Text("Active: ${state.providerLabel}", style = MaterialTheme.typography.labelLarge, color = SarthiColors.GoldDark)
                Text(
                    text = "UAT build (-PAPP_ENV_LABEL=uat) connects to Vercel + Supabase (/api/uat/*).\n" +
                        "Production build (-PAPP_ENV_LABEL=production -PAPP_URL=https://<your-app>.amplifyapp.com) " +
                        "switches strictly to ProductionAwsRepository (/api/aws/*) in ${state.envConfig.awsRegion} with zero Supabase fallback.",
                    style = MaterialTheme.typography.bodySmall,
                    color = SarthiColors.InkMuted,
                )
                Spacer(modifier = Modifier.height(6.dp))
                OutlinedButton(onClick = onPingHealth) {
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

        // Editable School Settings
        Surface(
            color = SarthiColors.SurfaceWhite,
            shape = MaterialTheme.shapes.medium,
            border = BorderStroke(1.dp, SarthiColors.Border),
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("School Settings", style = MaterialTheme.typography.titleSmall, color = SarthiColors.Navy)
                OutlinedTextField(value = schoolName, onValueChange = { schoolName = it }, label = { Text("School Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = cutoffTime, onValueChange = { cutoffTime = it }, label = { Text("Late Attendance Cutoff (HH:mm)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = prefix, onValueChange = { prefix = it }, label = { Text("Student ID Prefix") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = bucket, onValueChange = { bucket = it }, label = { Text("Cloudflare R2 Bucket") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        onSaveSettings(
                            settings.copy(
                                schoolName = schoolName.trim(),
                                cutoffTime = cutoffTime.trim(),
                                studentIdPrefix = prefix.trim(),
                                r2BucketName = bucket.trim(),
                            )
                        )
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SarthiColors.Navy, contentColor = Color.White),
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text("Save Settings", fontWeight = FontWeight.SemiBold) }
            }
        }
    }
}
