package com.successsarthi.app.data.model

import java.util.UUID
import kotlinx.serialization.Serializable

/**
 * Collision-resistant client record ID. Millisecond-only IDs collide when two
 * admins create records at the same moment; a UUID suffix prevents that while
 * keeping the readable collection prefix existing data uses.
 */
fun newRecordId(prefix: String): String {
    val clean = prefix.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.ifBlank { "rec" }
    return "$clean-${UUID.randomUUID()}"
}

@Serializable
data class PublicContentItem(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val section: String = "gallery",
    val title: String = "",
    val subtitle: String = "",
    val category: String = "",
    val mediaUrl: String = "",
    val r2Key: String? = null,
    val visible: Boolean = true,
    val sortOrder: Int = 0,
    val consentVerified: Boolean? = null,
    val updatedAt: String = "",
)

@Serializable
data class SchoolClass(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val name: String = "",
    val section: String = "",
    val capacity: Int? = null,
    val classTeacherId: String? = null,
    val teacherName: String = "",
    val coTeachers: List<String>? = null,
    val monthlyFee: Double = 0.0,
    val studentCount: Int = 0,
)

@Serializable
data class StudentMark(
    val subject: String = "",
    val score: Double = 0.0,
    val maxScore: Double = 100.0,
    val grade: String = "",
    val examName: String? = null,
    val enteredBy: String? = null,
    val updatedAt: String? = null,
    val notifiedStudent: Boolean? = null,
    val notifiedClassTeacher: Boolean? = null,
)

@Serializable
data class StudentRecord(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val loginId: String = "",
    val name: String = "",
    val className: String = "",
    val section: String = "",
    val rollNo: String = "",
    val cardCode: String = "",
    val cardUid: String? = null,
    val cardStatus: String? = "active",
    val photoUrl: String? = null,
    val photoR2Key: String? = null,
    val guardianName: String = "",
    val guardianPhone: String = "",
    val parentalConsent: Boolean = false,
    val status: String = "active",
    val feeDue: Double = 0.0,
    val attendancePct: Double = 0.0,
    val lastRemarks: String = "",
    val achievements: List<String> = emptyList(),
    val marks: List<StudentMark> = emptyList(),
    val ownerUid: String? = null,
    val mustChangePassword: Boolean? = null,
    val passwordChangedAt: String? = null,
    val enrollmentType: String? = "school",
    val dateOfBirth: String? = null,
    val address: String? = null,
    val admissionType: String = "new",
    val joiningDate: String? = null,
    val pendingFromMonth: String? = null,
    val openingBalancePaise: Long = 0L,
    val guardianPhones: List<String> = emptyList(),
    val guardianEmail: String? = null,
)

@Serializable
data class LeaveRequest(
    val id: String = "",
    val date: String = "",
    val reason: String = "",
    val status: String = "pending",
)

@Serializable
data class StaffRecord(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val loginId: String = "",
    val name: String = "",
    val email: String? = null,
    val role: String = "teacher",
    val department: String = "",
    val cardCode: String = "",
    val cardUid: String? = null,
    val phone: String = "",
    val salary: Double = 0.0,
    val leaveBalance: Int = 0,
    val assignedClasses: List<String> = emptyList(),
    val assignedSubjects: List<String> = emptyList(),
    val modules: List<String> = emptyList(),
    val leaveRequests: List<LeaveRequest> = emptyList(),
    val photoUrl: String? = null,
    val photoR2Key: String? = null,
)

@Serializable
data class AdmissionRecord(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val applicantName: String = "",
    val targetClass: String = "",
    val guardianName: String = "",
    val phone: String = "",
    val email: String = "",
    val notes: String = "",
    val documentKey: String? = null,
    val documentName: String? = null,
    val status: String = "pending",
    val createdAt: String = "",
)

@Serializable
data class CardReaderDevice(
    val id: String = "",
    val name: String = "",
    val deviceCode: String = "",
    val gate: String = "",
    val kind: String = "android-phone",
    val approved: Boolean = true,
    val lastSeen: String = "",
)

@Serializable
data class AttendanceEvent(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val cardCode: String = "",
    val readerId: String = "",
    val personId: String = "",
    val personName: String = "",
    val personType: String = "student",
    val eventType: String = "tap_in",
    val timestampMs: Long = 0L,
    val dateKey: String = "",
    val reason: String? = null,
    val offlineSynced: Boolean = true,
    val parentAlertSent: Boolean? = null,
    val credentialType: String? = null,
    val technology: String? = null,
    val sessionId: String? = null,
    val attendanceStatus: String? = null,
)

@Serializable
data class InventoryItem(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val kind: String = "book",
    val sku: String = "",
    val title: String = "",
    val classTag: String = "",
    val price: Double = 0.0,
    val stock: Int = 0,
    val issuedTo: String? = null,
    val dueDate: String? = null,
    val fineAmount: Double? = null,
)

@Serializable
data class BillLineItem(
    val label: String = "",
    val qty: Int = 1,
    val price: Double = 0.0,
    val sku: String? = null,
)

@Serializable
data class FeeBill(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val billNumber: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val className: String = "",
    val items: List<BillLineItem> = emptyList(),
    val subtotal: Double = 0.0,
    val discount: Double = 0.0,
    val lateFee: Double = 0.0,
    val total: Double = 0.0,
    val paymentMode: String = "upi",
    val status: String = "paid",
    val reason: String? = null,
    val gatewayEventId: String? = null,
    val dateKey: String = "",
    val createdAt: String = "",
)

@Serializable
data class NoticeRecord(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val title: String = "",
    val body: String = "",
    val audience: String = "everyone",
    val targetValue: String = "",
    val channel: String = "portal_push",
    val templateName: String = "",
    val scheduledAt: String = "",
    val status: String = "sent",
    val recipientCount: Int = 0,
    val optInCount: Int = 0,
    val senderName: String? = null,
    val senderRole: String? = null,
)

@Serializable
data class AcademicAttachment(
    val key: String = "",
    val name: String = "",
    val url: String = "",
    val contentType: String = "",
    val size: Long = 0L,
)

@Serializable
data class AcademicItem(
    val id: String = "",
    val kind: String = "homework",
    val className: String = "",
    val section: String = "",
    val subject: String = "",
    val title: String = "",
    val dateOrSlot: String = "",
    val teacherName: String = "",
    val published: Boolean = true,
    val description: String = "",
    val dueDate: String = "",
    val attachments: List<AcademicAttachment> = emptyList(),
    val tableColumns: List<String> = emptyList(),
    val tableRows: List<List<String>> = emptyList(),
    val publishedAt: String? = null,
)

@Serializable
data class HolidayEvent(
    val id: String = "",
    val title: String = "",
    val date: String = "",
    val kind: String = "holiday",
)

@Serializable
data class AuditEntry(
    val id: String = "",
    val actorName: String = "",
    val actorRole: String = "",
    val action: String = "",
    val entityType: String = "",
    val entityId: String = "",
    val reason: String = "",
    val createdAt: String = "",
)

@Serializable
data class WebsiteSectionConfig(
    val id: String = "",
    val label: String = "",
    val enabled: Boolean = true,
    val order: Int = 0,
    val heading: String? = null,
    val subheading: String? = null,
    val badgeText: String? = null,
    val primaryCtaLabel: String? = null,
    val secondaryCtaLabel: String? = null,
    val backgroundTone: String? = null,
    val accentColor: String? = null,
)

@Serializable
data class WebsiteConfig(
    val version: Int = 1,
    val updatedAt: String = "",
    val updatedBy: String? = null,
    val primaryColor: String? = "#0F2942",
    val accentColor: String? = "#C99A32",
    val nfcLabel: String? = "Attendance System",
    val nfcTitle: String? = "13.56 MHz",
    val nfcSubtitle: String? = "NTAG213 tap confirmation < 2s",
    val footerText: String? = null,
    val inventoryEnabled: Boolean = false,
    val sections: List<WebsiteSectionConfig> = emptyList(),
)

@Serializable
data class WebsiteSnapshotVersion(
    val version: Int = 1,
    val publishedAt: String = "",
    val publishedBy: String = "",
    val note: String? = null,
    val config: WebsiteConfig = WebsiteConfig(),
)

fun defaultWebsiteSections(): List<WebsiteSectionConfig> = listOf(
    WebsiteSectionConfig(
        id = "topper",
        label = "Topper Showcase Banner",
        enabled = true,
        order = 1,
        heading = "Overall School Topper",
        subheading = "Honour Roll & Class Toppers",
        badgeText = "Overall School Topper",
        backgroundTone = "navy",
        accentColor = "#FCD34D",
    ),
    WebsiteSectionConfig(
        id = "hero",
        label = "Hero Banner",
        enabled = true,
        order = 2,
        heading = "Grounded academics, daily clarity for every family.",
        subheading = "Success Sarthi unites classroom learning, NFC card attendance, transparent fee billing, and parent updates in one campus system.",
        badgeText = "Admissions 2027–28 · K–12 Day Campus",
        primaryCtaLabel = "Apply for Admission",
        secondaryCtaLabel = "Student, Teacher & Admin ERP",
        backgroundTone = "light",
    ),
    WebsiteSectionConfig(
        id = "stats",
        label = "Institutional Highlights Strip",
        enabled = true,
        order = 3,
        heading = "Campus Highlights",
        subheading = "Live enrollment, 13.56 MHz NFC attendance, library collection, and academic session.",
        backgroundTone = "light",
    ),
    WebsiteSectionConfig(
        id = "catalog",
        label = "Academic Catalog & Facilities",
        enabled = true,
        order = 4,
        heading = "Academic Catalog & Facilities",
        subheading = "Updated directly from the Success Sarthi Admin CMS with no developer deployment needed.",
        primaryCtaLabel = "Enquire for placement",
        secondaryCtaLabel = "Manage content in ERP",
        backgroundTone = "light",
    ),
    WebsiteSectionConfig(
        id = "gallery",
        label = "Campus Gallery",
        enabled = true,
        order = 5,
        heading = "Campus Gallery",
        subheading = "Student names and photographs appear publicly only after recorded parental consent (DPDP aligned).",
        backgroundTone = "light",
    ),
    WebsiteSectionConfig(
        id = "notices",
        label = "School Notices",
        enabled = true,
        order = 6,
        heading = "School Notices",
        subheading = "Announcements published for families, prospective parents, and staff.",
        backgroundTone = "light",
    ),
    WebsiteSectionConfig(
        id = "contact",
        label = "Campus Contact Details",
        enabled = true,
        order = 7,
        heading = "Campus Contact & Office Hours",
        subheading = "Visit the admissions office or reach us by phone and email.",
        backgroundTone = "light",
    ),
    WebsiteSectionConfig(
        id = "admissions",
        label = "Admission Enquiry & Upload",
        enabled = true,
        order = 8,
        heading = "Admission Enquiry & Document Upload",
        subheading = "Submit an enquiry online. Supporting PDFs/images route directly to Cloudflare R2 presigned storage when configured.",
        primaryCtaLabel = "Submit Enquiry",
        backgroundTone = "light",
    ),
    WebsiteSectionConfig(
        id = "footer",
        label = "Footer",
        enabled = true,
        order = 9,
        heading = "Success Sarthi",
        subheading = "Multi-school ready · AWS Amplify & Cloudflare R2 compatible codebase",
        backgroundTone = "slate",
    ),
)

fun defaultWebsiteConfig(): WebsiteConfig = WebsiteConfig(
    version = 1,
    updatedAt = "2026-12-20T00:00:00.000Z",
    updatedBy = "System Default",
    primaryColor = "#0F2942",
    accentColor = "#C99A32",
    nfcLabel = "Attendance System",
    nfcTitle = "13.56 MHz",
    nfcSubtitle = "NTAG213 tap confirmation < 2s",
    footerText = "Multi-school ready · AWS Amplify & Cloudflare R2 compatible codebase",
    sections = defaultWebsiteSections(),
)

@Serializable
data class SchoolSettings(
    val schoolId: String = "success-sarthi",
    val schoolName: String = "Success Sarthi",
    val schoolTagline: String? = null,
    val academicSession: String? = "2026–27",
    val heroBadgeText: String? = null,
    val schoolAddress: String? = null,
    val schoolPhone: String? = null,
    val schoolPhones: List<String> = emptyList(),
    val schoolEmail: String? = null,
    val schoolLogoUrl: String? = null,
    val showTopperBanner: Boolean? = true,
    val featuredTopperStudentId: String? = "",
    val libraryCountDisplay: String? = "",
    val dbProvider: String = "postgres-rest",
    val r2BucketName: String = "success-sarthi-media",
    val r2PublicBaseUrl: String = "",
    val cutoffTime: String = "08:30",
    val schoolGstin: String = "",
    val studentIdPrefix: String = "SS-2026-",
    val studentIdNextSeq: Int = 105,
    val studentIdPadding: Int = 3,
    val studentIdSuffix: String = "",
    val sectionsEnabled: Boolean? = true,
    val hasCoaching: Boolean? = false,
    val coachingIdPrefix: String? = "SC-2026-",
    val coachingIdNextSeq: Int? = 1,
    val coachingIdPadding: Int? = 3,
    val coachingIdSuffix: String? = "",
    val websiteConfig: WebsiteConfig? = null,
    val websiteDraft: WebsiteConfig? = null,
    val websiteHistory: List<WebsiteSnapshotVersion>? = null,
)

@Serializable
data class UserProfileRecord(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val email: String? = null,
    val displayName: String = "",
    val emailVerified: Boolean = false,
    val role: String = "visitor",
    val approvalStatus: String? = null,
    val isProtectedAdmin: Boolean? = null,
    val authProvider: String = "firebase",
    val authMethods: List<String> = emptyList(),
    val loginCount: Int = 1,
    val firstLoginAt: String? = null,
    val lastLoginAt: String = "",
)

@Serializable
data class AccountAuditRecord(
    val id: String = "",
    val actorUid: String = "",
    val actorEmail: String? = null,
    val targetUid: String = "",
    val targetEmail: String? = null,
    val action: String = "",
    val createdAt: String = "",
)

@Serializable
data class NotificationOutboxRecord(
    val id: String = "",
    val schoolId: String = "success-sarthi",
    val channel: String = "",
    val eventType: String = "",
    val recipient: String = "",
    val subject: String = "",
    val status: String = "",
    val attempts: Int = 0,
    val lastError: String? = null,
    val createdAt: String = "",
    val sentAt: String? = null,
)

@Serializable
data class ErpSnapshot(
    val authenticated: Boolean = false,
    val role: String = "visitor",
    val approvalStatus: String = "pending_review",
    val settings: SchoolSettings = SchoolSettings(),
    val content: List<PublicContentItem> = emptyList(),
    val classes: List<SchoolClass> = emptyList(),
    val students: List<StudentRecord> = emptyList(),
    val staff: List<StaffRecord> = emptyList(),
    val admissions: List<AdmissionRecord> = emptyList(),
    val readers: List<CardReaderDevice> = emptyList(),
    val attendance: List<AttendanceEvent> = emptyList(),
    val inventory: List<InventoryItem> = emptyList(),
    val bills: List<FeeBill> = emptyList(),
    val notices: List<NoticeRecord> = emptyList(),
    val academics: List<AcademicItem> = emptyList(),
    val holidays: List<HolidayEvent> = emptyList(),
    val audit_logs: List<AuditEntry> = emptyList(),
    val users: List<UserProfileRecord> = emptyList(),
)

@Serializable
data class StudentLoginSummary(
    val id: String = "",
    val loginId: String = "",
    val name: String = "",
    val className: String = "",
    val section: String = "",
)

@Serializable
data class StudentLoginResponse(
    val ok: Boolean = false,
    val token: String = "",
    val mustChangePassword: Boolean = false,
    val student: StudentLoginSummary? = null,
    val error: String? = null,
)

@Serializable
data class StudentChangePasswordResponse(
    val ok: Boolean = false,
    val token: String = "",
    val mustChangePassword: Boolean = false,
    val passwordChangedAt: String? = null,
    val error: String? = null,
)

@Serializable
data class AttendanceSummary(
    val totalRecords: Int = 0,
    val distinctDays: Int = 0,
    val presentCount: Int = 0,
    val lateCount: Int = 0,
    val tapOutCount: Int = 0,
    val duplicateCount: Int = 0,
    val rejectedCount: Int = 0,
)

@Serializable
data class StudentPortalData(
    val authenticated: Boolean = false,
    val mustChangePassword: Boolean = false,
    val schoolName: String? = null,
    val sectionsEnabled: Boolean? = true,
    val loginId: String? = null,
    val studentId: String? = null,
    val student: StudentRecord? = null,
    val attendance: List<AttendanceEvent> = emptyList(),
    val attendanceSummary: AttendanceSummary? = null,
    val bills: List<FeeBill> = emptyList(),
    val notices: List<NoticeRecord> = emptyList(),
    val academics: List<AcademicItem> = emptyList(),
    val holidays: List<HolidayEvent> = emptyList(),
)

@Serializable
data class AdminConsoleData(
    val users: List<UserProfileRecord> = emptyList(),
    val accountAudit: List<AccountAuditRecord> = emptyList(),
    val notifications: List<NotificationOutboxRecord> = emptyList(),
    val warnings: List<String> = emptyList(),
)

@Serializable
data class HealthStatus(
    val ok: Boolean = false,
    val appEnv: String = "",
    val backendProvider: String = "",
    val authProvider: String = "",
    val storageProvider: String = "",
    val schoolId: String = "",
    val region: String? = null,
    val warnings: List<String> = emptyList(),
    val timestamp: String = "",
    val error: String? = null,
)

@Serializable
data class AdmissionSubmitRequest(
    val applicantName: String,
    val targetClass: String,
    val guardianName: String,
    val phone: String,
    val email: String = "",
    val notes: String = "",
    val documentKey: String? = null,
    val documentName: String? = null,
)

@Serializable
data class AdmissionSubmitResult(
    val id: String,
    val storedIn: String,
    val message: String? = null,
)

@Serializable
data class SyncProfileResult(
    val syncedTo: List<String> = emptyList(),
    val role: String = "visitor",
    val approvalStatus: String = "pending_review",
    val isProtectedAdmin: Boolean = false,
)

@Serializable
data class AllocatedStudentIdResult(
    val studentId: String,
    val nextSeq: Int,
    val enrollmentType: String? = "school",
)

@Serializable
data class PublicTopper(
    val studentId: String = "",
    val name: String = "",
    val className: String = "",
    val section: String = "",
    val percentage: Double = 0.0,
    val grade: String = "-",
    val totalScore: Double = 0.0,
    val totalMax: Double = 0.0,
    val photoUrl: String? = null,
    val achievement: String? = null,
    val consentVerified: Boolean = false,
    val scope: String = "overall",
)

@Serializable
data class PublicToppers(
    val overall: PublicTopper? = null,
    val byClass: List<PublicTopper> = emptyList(),
)

@Serializable
data class PublicClassSummary(
    val id: String = "",
    val name: String = "",
    val section: String = "",
)

@Serializable
data class PublicOverviewResponse(
    val settings: SchoolSettings = SchoolSettings(),
    val items: List<PublicContentItem> = emptyList(),
    val gallery: List<PublicContentItem> = emptyList(),
    val classes: List<PublicClassSummary> = emptyList(),
    val toppers: PublicToppers = PublicToppers(),
    val studentCount: Int = 0,
    val classCount: Int = 0,
)

@Serializable
data class R2PresignUploadResponse(
    val configured: Boolean = false,
    val mode: String = "",
    val key: String = "",
    val uploadUrl: String? = null,
    val publicUrl: String? = null,
    val downloadUrl: String? = null,
    val expiresIn: Int = 300,
    val message: String? = null,
)

@Serializable
data class R2PresignDownloadResponse(
    val downloadUrl: String = "",
    val expiresIn: Int = 300,
    val mode: String = "",
)

@Serializable
data class WebsitePublishResponse(
    val ok: Boolean = false,
    val version: Int = 1,
    val restoredFromVersion: Int? = null,
    val websiteConfig: WebsiteConfig = WebsiteConfig(),
    val websiteHistory: List<WebsiteSnapshotVersion> = emptyList(),
)

@Serializable
data class SubmitMarksEntry(
    val studentId: String,
    val score: Double,
    val maxScore: Double = 100.0,
)

@Serializable
data class SubmitMarksRequest(
    val schoolId: String,
    val className: String,
    val section: String,
    val subject: String,
    val examName: String,
    val notifyStudent: Boolean = true,
    val notifyClassTeacher: Boolean = true,
    val entries: List<SubmitMarksEntry>,
)

@Serializable
data class SubmitMarksResponse(
    val ok: Boolean = false,
    val error: String? = null,
    val updatedCount: Int = 0,
    val notifiedCount: Int = 0,
    val classTeacherName: String? = null,
    val updatedStudents: List<StudentRecord> = emptyList(),
    val createdNotices: List<NoticeRecord> = emptyList(),
    val auditEntry: AuditEntry? = null,
)

fun SchoolSettings?.areSectionsEnabled(): Boolean = this?.sectionsEnabled != false

fun formatClassLabel(
    className: String?,
    section: String?,
    sectionsEnabled: Boolean = true,
): String {
    val cleanClass = className?.trim().orEmpty()
    val cleanSection = section?.trim().orEmpty()
    if (cleanClass.isEmpty()) return if (sectionsEnabled) cleanSection else ""
    if (!sectionsEnabled || cleanSection.isEmpty()) return cleanClass
    return "$cleanClass-$cleanSection"
}

fun normalizeClassKey(
    className: String?,
    section: String?,
    sectionsEnabled: Boolean = true,
): String = formatClassLabel(className, section, sectionsEnabled).lowercase()

fun splitClassTag(tag: String?, sectionsEnabled: Boolean = true): Pair<String, String> {
    val raw = tag?.trim().orEmpty()
    if (raw.isEmpty()) return "" to ""
    val idx = raw.lastIndexOf('-')
    if (!sectionsEnabled) {
        if (idx > 0 && raw.length - idx - 1 <= 2 && raw.substring(idx + 1).trim().all { it.isLetterOrDigit() }) {
            return raw.substring(0, idx).trim() to ""
        }
        return raw to ""
    }
    if (idx <= 0) return raw to ""
    return raw.substring(0, idx).trim() to raw.substring(idx + 1).trim()
}

private val ISO_DATE_RE = Regex("""^\d{4}-\d{2}-\d{2}$""")
private val SIMPLE_EMAIL_RE = Regex("""^[^\s@]+@[^\s@]+\.[^\s@]+$""")

fun todayIsoDateLocal(): String {
    val sdf = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
    return sdf.format(java.util.Date())
}

fun tomorrowIsoDate(): String {
    val cal = java.util.Calendar.getInstance()
    cal.add(java.util.Calendar.DAY_OF_YEAR, 1)
    val sdf = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
    return sdf.format(cal.time)
}

fun currentMonthIso(): String {
    val sdf = java.text.SimpleDateFormat("yyyy-MM", java.util.Locale.US)
    return sdf.format(java.util.Date())
}

fun isAcademicPastDue(dueDate: String?, today: String = todayIsoDateLocal()): Boolean {
    val clean = dueDate?.trim().orEmpty()
    if (!ISO_DATE_RE.matches(clean)) return false
    return clean < today
}

fun isValidGuardianPhone(raw: String): Boolean {
    val clean = raw.trim()
    if (clean.isEmpty()) return false
    val digits = clean.filter { it.isDigit() }
    return digits.length in 7..15 && clean.all { it.isDigit() || it in "+-() " }
}

fun normalizeGuardianPhones(primary: String, extras: List<String>): List<String> {
    val out = mutableListOf<String>()
    val seenDigits = mutableSetOf<String>()
    (listOf(primary) + extras).forEach { raw ->
        val trimmed = raw.trim()
        if (trimmed.isNotEmpty()) {
            val digits = trimmed.filter { it.isDigit() }
            val key = if (digits.isNotEmpty()) digits else trimmed.lowercase(java.util.Locale.US)
            if (seenDigits.add(key)) {
                out.add(trimmed)
            }
        }
    }
    return out
}

fun isValidEmailAddress(raw: String): Boolean {
    val clean = raw.trim()
    return clean.isEmpty() || SIMPLE_EMAIL_RE.matches(clean)
}

