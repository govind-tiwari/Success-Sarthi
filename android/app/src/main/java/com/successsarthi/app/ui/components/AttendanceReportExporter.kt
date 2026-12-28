package com.successsarthi.app.ui.components

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import androidx.core.content.FileProvider
import com.successsarthi.app.data.model.AttendanceEvent
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.nfc.protocol.ApduProtocol
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class AttendanceDailyRow(
    val student: StudentRecord,
    val status: String, // "PRESENT", "LATE", "ABSENT"
    val tapInMs: Long?,
    val tapOutMs: Long?,
)

data class AttendanceReportSnapshot(
    val schoolName: String,
    val scopeLabel: String,
    val dateKey: String,
    val rows: List<AttendanceDailyRow>,
    val totalStudents: Int,
    val presentCount: Int,
    val lateCount: Int,
    val absentCount: Int,
    val attendancePct: Int,
    val sectionsEnabled: Boolean = true,
)

private val IST_TZ: TimeZone = TimeZone.getTimeZone("Asia/Kolkata")

fun todayIstDateKey(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
    timeZone = IST_TZ
}.format(Date())

fun shiftIstDateKey(dateKey: String, deltaDays: Int): String {
    return try {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = IST_TZ }
        val cal = Calendar.getInstance(IST_TZ)
        cal.time = sdf.parse(dateKey) ?: Date()
        cal.add(Calendar.DAY_OF_YEAR, deltaDays)
        sdf.format(cal.time)
    } catch (_: Exception) {
        todayIstDateKey()
    }
}

fun formatIstClockShort(timestampMs: Long?): String {
    if (timestampMs == null || timestampMs <= 0L) return "—"
    return try {
        SimpleDateFormat("hh:mm a", Locale.US).apply { timeZone = IST_TZ }.format(Date(timestampMs))
    } catch (_: Exception) {
        "—"
    }
}

fun formatIstDatePretty(dateKey: String): String {
    return try {
        val inFmt = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = IST_TZ }
        val outFmt = SimpleDateFormat("dd MMM yyyy (EEE)", Locale.US).apply { timeZone = IST_TZ }
        outFmt.format(inFmt.parse(dateKey) ?: Date())
    } catch (_: Exception) {
        dateKey
    }
}

fun matchesStudentAttendanceEvent(student: StudentRecord, evt: AttendanceEvent): Boolean {
    if (evt.personId.isNotBlank() &&
        (evt.personId == student.id || evt.personId.equals(student.loginId, ignoreCase = true))
    ) {
        return true
    }
    val evtCode = evt.cardCode.trim().uppercase(Locale.US)
    val evtUid = ApduProtocol.normalizeNfcIdentifier(evtCode)
    val stuCode = student.cardCode.trim().uppercase(Locale.US)
    val stuUid = ApduProtocol.normalizeNfcIdentifier(student.cardUid.orEmpty())
    if (stuCode.isNotBlank() && evtCode == stuCode) return true
    if (stuUid.length >= 4 && evtUid == stuUid) return true
    return false
}

fun buildDailyAttendanceReport(
    schoolName: String,
    scopeLabel: String,
    dateKey: String,
    students: List<StudentRecord>,
    events: List<AttendanceEvent>,
    sectionsEnabled: Boolean = true,
): AttendanceReportSnapshot {
    val dayEvents = events.filter { evt ->
        evt.dateKey == dateKey &&
            evt.eventType != "rejected_unknown" &&
            evt.eventType != "rejected_blocked" &&
            evt.eventType != "duplicate_ignored" &&
            !evt.attendanceStatus.equals("REJECTED", ignoreCase = true) &&
            !evt.attendanceStatus.equals("DUPLICATE", ignoreCase = true)
    }

    val rows = students
        .filter { it.status != "transferred" }
        .sortedWith(compareBy({ it.className }, { if (sectionsEnabled) it.section else "" }, { it.rollNo.padStart(5, '0') }, { it.name }))
        .map { student ->
            val stuEvents = dayEvents.filter { matchesStudentAttendanceEvent(student, it) }
            val tapIns = stuEvents
                .filter { it.eventType == "tap_in" || it.eventType == "manual_correction" }
                .sortedBy { it.timestampMs }
            val tapOuts = stuEvents
                .filter { it.eventType == "tap_out" }
                .sortedByDescending { it.timestampMs }

            val firstIn = tapIns.firstOrNull()
            val lastOut = tapOuts.firstOrNull()
            val status = when {
                firstIn == null && lastOut == null -> "ABSENT"
                firstIn?.attendanceStatus.equals("LATE", ignoreCase = true) -> "LATE"
                else -> "PRESENT"
            }
            AttendanceDailyRow(
                student = student,
                status = status,
                tapInMs = firstIn?.timestampMs,
                tapOutMs = lastOut?.timestampMs,
            )
        }

    val total = rows.size
    val presentOnly = rows.count { it.status == "PRESENT" }
    val late = rows.count { it.status == "LATE" }
    val absent = rows.count { it.status == "ABSENT" }
    val pct = if (total > 0) (((presentOnly + late).toFloat() / total.toFloat()) * 100f).toInt() else 0

    return AttendanceReportSnapshot(
        schoolName = schoolName.ifBlank { "Success Sarthi" },
        scopeLabel = scopeLabel,
        dateKey = dateKey,
        rows = rows,
        totalStudents = total,
        presentCount = presentOnly,
        lateCount = late,
        absentCount = absent,
        attendancePct = pct,
        sectionsEnabled = sectionsEnabled,
    )
}

private fun csvEscape(value: String): String {
    val clean = value.replace("\"", "\"\"")
    return if (clean.contains(',') || clean.contains('"') || clean.contains('\n')) "\"$clean\"" else clean
}

private fun reportBaseFilename(report: AttendanceReportSnapshot): String {
    val safeScope = report.scopeLabel.replace(Regex("[^a-zA-Z0-9_-]+"), "_").trim('_').ifBlank { "School" }
    return "Attendance_${safeScope}_${report.dateKey}"
}

fun exportAttendanceCsv(context: Context, report: AttendanceReportSnapshot): File {
    val dir = File(context.cacheDir, "reports").apply { mkdirs() }
    val file = File(dir, "${reportBaseFilename(report)}.csv")
    val sb = StringBuilder()
    // UTF-8 BOM ensures Excel opens unicode names & symbols cleanly
    sb.append('\uFEFF')
    sb.appendLine(listOf("School", "Scope", "Date", "Total Students", "Present", "Late", "Absent", "Attendance %").joinToString(",") { csvEscape(it) })
    sb.appendLine(
        listOf(
            report.schoolName,
            report.scopeLabel,
            report.dateKey,
            report.totalStudents.toString(),
            report.presentCount.toString(),
            report.lateCount.toString(),
            report.absentCount.toString(),
            "${report.attendancePct}%",
        ).joinToString(",") { csvEscape(it) }
    )
    sb.appendLine()
    sb.appendLine(listOf("S.No", "Student ID", "Student Name", "Class", "Roll No", "Status", "Tap-In", "Tap-Out", "Guardian Phone").joinToString(","))
    report.rows.forEachIndexed { idx, row ->
        val s = row.student
        sb.appendLine(
            listOf(
                (idx + 1).toString(),
                s.loginId,
                s.name,
                formatClassLabel(s.className, s.section, report.sectionsEnabled),
                s.rollNo,
                row.status,
                formatIstClockShort(row.tapInMs),
                formatIstClockShort(row.tapOutMs),
                s.guardianPhone,
            ).joinToString(",") { csvEscape(it) }
        )
    }
    file.writeText(sb.toString(), Charsets.UTF_8)
    return file
}

fun exportAttendancePdf(context: Context, report: AttendanceReportSnapshot): File {
    val dir = File(context.cacheDir, "reports").apply { mkdirs() }
    val file = File(dir, "${reportBaseFilename(report)}.pdf")

    val pageWidth = 595 // A4 width in PostScript points (72 dpi)
    val pageHeight = 842
    val margin = 32f
    val rowHeight = 20f

    val navyPaint = Paint().apply {
        color = Color.parseColor("#0F2942")
        style = Paint.Style.FILL
    }
    val headerTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textSize = 16f
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    val headerSubPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#E2E8F0")
        textSize = 9.5f
    }
    val tableHeaderBg = Paint().apply {
        color = Color.parseColor("#F1F5F9")
        style = Paint.Style.FILL
    }
    val colHeaderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#0F2942")
        textSize = 8.5f
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    val cellPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#0F172A")
        textSize = 8.5f
    }
    val linePaint = Paint().apply {
        color = Color.parseColor("#CBD5E1")
        strokeWidth = 0.6f
    }
    val statusPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = 8.5f
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }

    val colX = floatArrayOf(
        margin,           // S.No
        margin + 28f,     // Student ID
        margin + 108f,    // Name
        margin + 258f,    // Class
        margin + 318f,    // Status
        margin + 392f,    // Tap-In
        margin + 462f,    // Tap-Out
    )

    val pdf = PdfDocument()
    var pageNumber = 1
    var page = pdf.startPage(PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNumber).create())
    var canvas = page.canvas

    fun drawPageHeader(isFirstPage: Boolean): Float {
        canvas.drawRect(margin, margin, pageWidth - margin, margin + if (isFirstPage) 68f else 40f, navyPaint)
        canvas.drawText(report.schoolName, margin + 12f, margin + 24f, headerTextPaint)
        if (isFirstPage) {
            canvas.drawText(
                "Attendance Report · ${report.scopeLabel} · ${formatIstDatePretty(report.dateKey)}",
                margin + 12f,
                margin + 42f,
                headerSubPaint,
            )
            canvas.drawText(
                "Total: ${report.totalStudents}   Present: ${report.presentCount}   Late: ${report.lateCount}   Absent: ${report.absentCount}   Rate: ${report.attendancePct}%",
                margin + 12f,
                margin + 58f,
                headerSubPaint,
            )
        } else {
            canvas.drawText("Attendance Report (cont.) · ${report.scopeLabel} · ${report.dateKey}", margin + 12f, margin + 34f, headerSubPaint)
        }
        var y = margin + if (isFirstPage) 82f else 52f
        canvas.drawRect(margin, y, pageWidth - margin, y + 20f, tableHeaderBg)
        val headers = listOf("#", "Student ID", "Student Name", "Class", "Status", "Tap-In", "Tap-Out")
        headers.forEachIndexed { idx, label ->
            canvas.drawText(label, colX[idx] + 4f, y + 13.5f, colHeaderPaint)
        }
        y += 20f
        canvas.drawLine(margin, y, pageWidth - margin, y, linePaint)
        return y
    }

    var y = drawPageHeader(true)
    report.rows.forEachIndexed { idx, row ->
        if (y + rowHeight > pageHeight - margin - 20f) {
            canvas.drawText("Page $pageNumber", pageWidth - margin - 40f, pageHeight - 16f, colHeaderPaint)
            pdf.finishPage(page)
            pageNumber++
            page = pdf.startPage(PdfDocument.PageInfo.Builder(pageWidth, pageHeight, pageNumber).create())
            canvas = page.canvas
            y = drawPageHeader(false)
        }
        val textY = y + 13.5f
        val nameClipped = if (row.student.name.length > 26) row.student.name.take(25) + "…" else row.student.name
        canvas.drawText((idx + 1).toString(), colX[0] + 4f, textY, cellPaint)
        canvas.drawText(row.student.loginId.take(15), colX[1] + 4f, textY, cellPaint)
        canvas.drawText(nameClipped, colX[2] + 4f, textY, cellPaint)
        canvas.drawText(formatClassLabel(row.student.className, row.student.section, report.sectionsEnabled).take(10), colX[3] + 4f, textY, cellPaint)

        statusPaint.color = when (row.status) {
            "PRESENT" -> Color.parseColor("#047857")
            "LATE" -> Color.parseColor("#B45309")
            else -> Color.parseColor("#B91C1C")
        }
        canvas.drawText(row.status, colX[4] + 4f, textY, statusPaint)
        canvas.drawText(formatIstClockShort(row.tapInMs), colX[5] + 4f, textY, cellPaint)
        canvas.drawText(formatIstClockShort(row.tapOutMs), colX[6] + 4f, textY, cellPaint)
        y += rowHeight
        canvas.drawLine(margin, y, pageWidth - margin, y, linePaint)
    }

    canvas.drawText(
        "Generated by ${report.schoolName} ERP · Page $pageNumber",
        margin,
        pageHeight - 16f,
        colHeaderPaint,
    )
    pdf.finishPage(page)

    FileOutputStream(file).use { out ->
        pdf.writeTo(out)
    }
    pdf.close()
    return file
}

fun shareReportFile(context: Context, file: File, mimeType: String, chooserTitle: String) {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    val intent = Intent(Intent.ACTION_SEND).apply {
        type = mimeType
        putExtra(Intent.EXTRA_STREAM, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    context.startActivity(Intent.createChooser(intent, chooserTitle))
}
