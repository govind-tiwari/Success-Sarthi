package com.successsarthi.app.ui.state

import java.util.Locale

/**
 * Student CSV import parsing/validation. Mirrors src/lib/studentCsvImport.ts.
 *
 * Columns: Name, Class, Section, Guardian, Phone, CardCode,
 * LoginId(optional), FeeDue(optional, blank = 0).
 *
 * Safety: RFC 4180 parsing, required name/class/real guardian phone, class
 * must exist, no fake phone/guardian/class/card code, duplicate LoginId and
 * CardCode abort before ID allocation, per-class roll numbers, explicit
 * FeeDue default 0, fee-plan enrollment is not automatic.
 */
data class StudentCsvRow(
    val lineNo: Int,
    val name: String,
    val className: String,
    val section: String,
    val guardianName: String,
    val phone: String,
    val cardCode: String,
    val explicitLoginId: String,
    val feeDue: Double,
    val rollNo: String,
)

data class StudentCsvParseResult(
    val rows: List<StudentCsvRow>,
    val errors: List<String>,
)

const val STUDENT_CSV_COLUMNS_HINT =
    "Name, Class, Section, Guardian, Phone, CardCode, LoginId(optional), FeeDue(optional, blank = 0)"

const val STUDENT_CSV_IMPORT_NOTE =
    "Class and guardian phone are required; no fake phone or card code is created. " +
        "Blank FeeDue means 0 dues. Fee-plan enrollment is not automatic after import."

/** RFC 4180 parser returning records with 1-based starting line numbers. */
fun parseRfc4180Csv(text: String): List<Pair<Int, List<String>>> {
    val records = mutableListOf<Pair<Int, List<String>>>()
    val src = text.removePrefix("\uFEFF")
    var field = StringBuilder()
    var record = mutableListOf<String>()
    var inQuotes = false
    var lineNo = 1
    var recordStartLine = 1
    var recordHasContent = false

    fun endRecord() {
        record.add(field.toString())
        field = StringBuilder()
        if (recordHasContent || record.any { it.trim().isNotEmpty() }) {
            records.add(recordStartLine to record.toList())
        }
        record = mutableListOf()
        recordHasContent = false
    }

    var i = 0
    while (i < src.length) {
        val ch = src[i]
        if (inQuotes) {
            if (ch == '"') {
                if (i + 1 < src.length && src[i + 1] == '"') {
                    field.append('"')
                    i++
                } else {
                    inQuotes = false
                }
            } else {
                if (ch == '\n') lineNo++
                field.append(ch)
            }
            recordHasContent = true
            i++
            continue
        }
        when {
            ch == '"' && field.toString().trim().isEmpty() -> {
                inQuotes = true
                field = StringBuilder()
                recordHasContent = true
            }
            ch == ',' -> {
                record.add(field.toString())
                field = StringBuilder()
                recordHasContent = true
            }
            ch == '\r' -> {
                if (i + 1 < src.length && src[i + 1] == '\n') i++
                endRecord()
                lineNo++
                recordStartLine = lineNo
            }
            ch == '\n' -> {
                endRecord()
                lineNo++
                recordStartLine = lineNo
            }
            else -> {
                field.append(ch)
                if (ch.toString().trim().isNotEmpty()) recordHasContent = true
            }
        }
        i++
    }
    if (inQuotes || field.isNotEmpty() || record.isNotEmpty()) {
        endRecord()
    }
    return records
}

fun isValidGuardianPhone(phone: String): Boolean {
    val digits = phone.filter { it.isDigit() }
    return digits.length in 10..15
}

fun parseStudentCsvImport(
    csvText: String,
    existingStudents: List<com.successsarthi.app.data.model.StudentRecord>,
    existingStaffCardCodes: List<String>,
    classes: List<com.successsarthi.app.data.model.SchoolClass>,
    sectionsEnabled: Boolean,
    maxRows: Int = 200,
): StudentCsvParseResult {
    val errors = mutableListOf<String>()
    val rows = mutableListOf<StudentCsvRow>()
    val records = parseRfc4180Csv(csvText)

    val existingLoginIds = existingStudents
        .map { it.loginId.trim().lowercase(Locale.US) }
        .filter { it.isNotEmpty() }
        .toSet()
    val existingCardCodes = mutableSetOf<String>()
    existingStudents.forEach { s ->
        val code = s.cardCode.trim().lowercase(Locale.US)
        if (code.isNotEmpty()) existingCardCodes.add(code)
    }
    existingStaffCardCodes.forEach { code ->
        val clean = code.trim().lowercase(Locale.US)
        if (clean.isNotEmpty()) existingCardCodes.add(clean)
    }
    val seenLoginIds = mutableSetOf<String>()
    val seenCardCodes = mutableSetOf<String>()

    data class ClassEntry(val name: String, val sections: MutableMap<String, String>)
    val classSections = mutableMapOf<String, ClassEntry>()
    classes.forEach { cls ->
        val nameKey = cls.name.trim().lowercase(Locale.US)
        if (nameKey.isEmpty()) return@forEach
        val entry = classSections.getOrPut(nameKey) { ClassEntry(cls.name.trim(), mutableMapOf()) }
        val section = cls.section.trim()
        entry.sections[section.lowercase(Locale.US)] = section
    }

    fun classKey(className: String, section: String): String =
        "${className.trim().lowercase(Locale.US)}|${section.trim().lowercase(Locale.US)}"

    val nextRollByClass = mutableMapOf<String, Int>()
    existingStudents.forEach { s ->
        val key = classKey(s.className, if (sectionsEnabled) s.section else "")
        val roll = s.rollNo.trim().toIntOrNull()
        if (roll != null) {
            nextRollByClass[key] = maxOf(nextRollByClass[key] ?: 0, roll)
        }
    }

    var dataRowCount = 0
    records.forEachIndexed { recordIdx, (lineNo, fields) ->
        val cols = fields.map { it.trim() }
        val isHeader = recordIdx == 0 &&
            cols.getOrNull(0)?.lowercase(Locale.US)?.contains("name") == true &&
            cols.getOrNull(1)?.lowercase(Locale.US)?.contains("class") == true
        if (isHeader) return@forEachIndexed
        if (cols.all { it.isEmpty() }) return@forEachIndexed
        dataRowCount++
        val name = cols.getOrNull(0).orEmpty()
        val rawClass = cols.getOrNull(1).orEmpty()
        val rawSection = cols.getOrNull(2).orEmpty()
        val guardianName = cols.getOrNull(3).orEmpty()
        val phone = cols.getOrNull(4).orEmpty()
        val cardCode = cols.getOrNull(5).orEmpty()
        val explicitLoginId = cols.getOrNull(6).orEmpty()
        val rawFeeDue = cols.getOrNull(7).orEmpty()

        if (name.isBlank()) {
            errors.add("Row $lineNo: Name is required.")
            return@forEachIndexed
        }
        if (rawClass.isBlank()) {
            errors.add("Row $lineNo: Class is required for \"$name\" (no default class is assumed).")
            return@forEachIndexed
        }
        val classEntry = classSections[rawClass.lowercase(Locale.US)]
        if (classEntry == null) {
            errors.add("Row $lineNo: Class \"$rawClass\" does not exist. Create the class first, then import.")
            return@forEachIndexed
        }
        var section = ""
        if (sectionsEnabled) {
            if (rawSection.isNotBlank()) {
                val matched = classEntry.sections[rawSection.lowercase(Locale.US)]
                if (matched == null) {
                    errors.add("Row $lineNo: Section \"$rawSection\" does not exist for class \"${classEntry.name}\".")
                    return@forEachIndexed
                }
                section = matched
            } else if (classEntry.sections.size == 1) {
                section = classEntry.sections.values.first()
            } else if (classEntry.sections.containsKey("a")) {
                section = classEntry.sections.getValue("a")
            } else {
                errors.add("Row $lineNo: Section is required for class \"${classEntry.name}\" (multiple sections exist).")
                return@forEachIndexed
            }
        }
        if (phone.isBlank()) {
            errors.add("Row $lineNo: Guardian phone is required for \"$name\" (no fake phone is used).")
            return@forEachIndexed
        }
        if (!isValidGuardianPhone(phone)) {
            errors.add("Row $lineNo: Guardian phone \"$phone\" for \"$name\" is not a valid phone number.")
            return@forEachIndexed
        }
        var feeDue = 0.0
        if (rawFeeDue.isNotBlank()) {
            val parsedFee = rawFeeDue.replace(Regex("[₹,\\s]"), "").toDoubleOrNull()
            if (parsedFee == null || parsedFee < 0) {
                errors.add("Row $lineNo: FeeDue \"$rawFeeDue\" for \"$name\" must be a number of 0 or more.")
                return@forEachIndexed
            }
            feeDue = parsedFee
        }
        if (explicitLoginId.isNotBlank()) {
            val lower = explicitLoginId.lowercase(Locale.US)
            when {
                lower in existingLoginIds -> {
                    errors.add("Row $lineNo: Student ID \"$explicitLoginId\" already exists.")
                    return@forEachIndexed
                }
                lower in seenLoginIds -> {
                    errors.add("Row $lineNo: Duplicate Student ID \"$explicitLoginId\" within CSV.")
                    return@forEachIndexed
                }
                else -> seenLoginIds.add(lower)
            }
        }
        if (cardCode.isNotBlank()) {
            val lowerCode = cardCode.lowercase(Locale.US)
            when {
                lowerCode in existingCardCodes -> {
                    errors.add("Row $lineNo: Card code \"$cardCode\" is already assigned to another student/staff member.")
                    return@forEachIndexed
                }
                lowerCode in seenCardCodes -> {
                    errors.add("Row $lineNo: Duplicate card code \"$cardCode\" within CSV.")
                    return@forEachIndexed
                }
                else -> seenCardCodes.add(lowerCode)
            }
        }

        val rollKey = classKey(classEntry.name, section)
        val nextRoll = (nextRollByClass[rollKey] ?: 0) + 1
        nextRollByClass[rollKey] = nextRoll

        rows.add(
            StudentCsvRow(
                lineNo = lineNo,
                name = name,
                className = classEntry.name,
                section = section,
                guardianName = guardianName,
                phone = phone,
                cardCode = cardCode,
                explicitLoginId = explicitLoginId,
                feeDue = feeDue,
                rollNo = nextRoll.toString().padStart(2, '0'),
            )
        )
    }

    if (dataRowCount > maxRows) {
        errors.add("CSV has $dataRowCount rows; import at most $maxRows students at a time.")
    }
    return if (errors.isNotEmpty()) {
        StudentCsvParseResult(emptyList(), errors)
    } else {
        StudentCsvParseResult(rows, errors)
    }
}
