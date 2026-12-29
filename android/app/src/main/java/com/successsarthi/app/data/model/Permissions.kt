package com.successsarthi.app.data.model

/**
 * Mirrors src/lib/auth/permissions.ts as the single client-side RBAC matrix.
 * Server routes still enforce authorization authoritatively.
 */
enum class AssignableRole(val wireValue: String, val label: String) {
    OWNER("owner", "Owner (Admin)"),
    EXECUTIVE("executive", "Executive"),
    STAFF("staff", "Staff"),
    TEACHER("teacher", "Teacher"),
    PARENT("parent", "Parent / Student");

    companion object {
        fun normalize(raw: String?): AssignableRole? = when (raw?.trim()?.lowercase()) {
            "owner", "admin" -> OWNER
            "executive" -> EXECUTIVE
            "staff", "office_staff" -> STAFF
            "teacher" -> TEACHER
            "parent", "student_parent" -> PARENT
            else -> null
        }
    }
}

enum class PortalModuleKey(val label: String) {
    OVERVIEW("Overview"),
    PEOPLE("People"),
    ATTENDANCE("Attendance"),
    BILLING("Billing"),
    ACADEMICS("Academics"),
    NOTICES("Notices"),
    OPERATIONS("Inventory"),
    CMS("Website"),
    AUDIT("Users"),
    SETTINGS("Cloud"),
    DEVELOPER("Dev Plane"),
}

object Permissions {
    private val matrix: Map<PortalModuleKey, Set<AssignableRole>> = mapOf(
        PortalModuleKey.OVERVIEW to setOf(
            AssignableRole.OWNER, AssignableRole.EXECUTIVE, AssignableRole.STAFF,
            AssignableRole.TEACHER, AssignableRole.PARENT
        ),
        PortalModuleKey.PEOPLE to setOf(AssignableRole.OWNER, AssignableRole.EXECUTIVE, AssignableRole.STAFF),
        PortalModuleKey.ATTENDANCE to setOf(
            AssignableRole.OWNER, AssignableRole.EXECUTIVE, AssignableRole.STAFF, AssignableRole.TEACHER
        ),
        PortalModuleKey.BILLING to setOf(AssignableRole.OWNER, AssignableRole.EXECUTIVE, AssignableRole.STAFF),
        PortalModuleKey.ACADEMICS to setOf(
            AssignableRole.OWNER, AssignableRole.EXECUTIVE, AssignableRole.TEACHER, AssignableRole.PARENT
        ),
        PortalModuleKey.NOTICES to setOf(
            AssignableRole.OWNER, AssignableRole.EXECUTIVE, AssignableRole.STAFF,
            AssignableRole.TEACHER, AssignableRole.PARENT
        ),
        PortalModuleKey.OPERATIONS to setOf(AssignableRole.OWNER, AssignableRole.EXECUTIVE, AssignableRole.STAFF),
        PortalModuleKey.CMS to setOf(AssignableRole.OWNER),
        PortalModuleKey.AUDIT to setOf(AssignableRole.OWNER, AssignableRole.EXECUTIVE),
        PortalModuleKey.SETTINGS to setOf(AssignableRole.OWNER),
    )

    fun isApproved(approvalStatus: String?): Boolean =
        approvalStatus != "pending_review" && approvalStatus != "suspended"

    fun isSuperAdmin(role: String?): Boolean =
        role?.trim()?.lowercase() == "super_admin"

    fun canAccessModule(role: String?, approvalStatus: String?, module: PortalModuleKey): Boolean {
        if (!isApproved(approvalStatus)) return false
        if (isSuperAdmin(role)) return module == PortalModuleKey.DEVELOPER
        if (module == PortalModuleKey.DEVELOPER) return false
        val normalized = AssignableRole.normalize(role) ?: return false
        return matrix[module]?.contains(normalized) == true
    }

    fun canReadAdminConsole(role: String?, approvalStatus: String?): Boolean {
        if (!isApproved(approvalStatus)) return false
        val normalized = AssignableRole.normalize(role)
        return normalized == AssignableRole.OWNER || normalized == AssignableRole.EXECUTIVE
    }

    fun isOwner(role: String?): Boolean = AssignableRole.normalize(role) == AssignableRole.OWNER

    fun canWriteCollection(role: String?, approvalStatus: String?, collection: String): Boolean {
        if (!isApproved(approvalStatus)) return false
        val normalized = AssignableRole.normalize(role) ?: return false
        if (collection == "users") return false
        if (normalized == AssignableRole.OWNER) return true
        if (normalized == AssignableRole.PARENT) return false
        return when (collection) {
            "settings", "content", "readers", "staff" -> false
            "classes" -> normalized == AssignableRole.EXECUTIVE
            "students", "admissions", "inventory", "bills", "holidays" ->
                normalized == AssignableRole.EXECUTIVE || normalized == AssignableRole.STAFF
            "attendance", "notices", "audit_logs" ->
                normalized == AssignableRole.EXECUTIVE ||
                    normalized == AssignableRole.STAFF ||
                    normalized == AssignableRole.TEACHER
            "academics" -> normalized == AssignableRole.EXECUTIVE || normalized == AssignableRole.TEACHER
            else -> false
        }
    }

    fun roleDisplayLabel(role: String?): String = when {
        isSuperAdmin(role) -> "Super Admin"
        else -> AssignableRole.normalize(role)?.label ?: "Pending Role Assignment"
    }

    fun validateNewStudentPassword(newPassword: String, loginId: String): String? {
        if (newPassword.length < 8) return "New password must be at least 8 characters long."
        if (newPassword.length > 128) return "New password cannot exceed 128 characters."
        if (newPassword.trim().equals("password", ignoreCase = true)) {
            return "Choose a new password different from the default password."
        }
        if (loginId.isNotBlank() && newPassword.trim().equals(loginId.trim(), ignoreCase = true)) {
            return "New password cannot be the same as your Student ID."
        }
        return null
    }
}
