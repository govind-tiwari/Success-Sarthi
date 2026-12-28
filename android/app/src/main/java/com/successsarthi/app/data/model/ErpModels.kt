package com.successsarthi.app.data.model

import kotlinx.serialization.Serializable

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
data class SchoolSettings(
    val schoolId: String = "success-sarthi",
    val schoolName: String = "Success Sarthi",
    val schoolTagline: String? = null,
    val academicSession: String? = "2026–27",
    val heroBadgeText: String? = null,
    val schoolAddress: String? = null,
    val schoolPhone: String? = null,
    val schoolEmail: String? = null,
    val schoolLogoUrl: String? = null,
    val showTopperBanner: Boolean? = true,
    val featuredTopperStudentId: String? = "",
    val libraryCountDisplay: String? = "6,400+",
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
data class PublicOverviewResponse(
    val settings: SchoolSettings = SchoolSettings(),
    val items: List<PublicContentItem> = emptyList(),
    val toppers: PublicToppers = PublicToppers(),
    val studentCount: Int = 0,
    val classCount: Int = 0,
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

