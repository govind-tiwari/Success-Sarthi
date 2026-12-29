package com.successsarthi.app.data.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

class StepUpRequiredException(
    override val message: String = "Step-up verification is required for this privileged developer action.",
) : Exception(message)

// Shared pagination metadata (optional for backward compatibility)
@Serializable
data class DevPageInfo(
    val limit: Int = 25,
    val offset: Int = 0,
    val hasMore: Boolean = false,
    val nextOffset: Int? = null,
)

// 1. Health
@Serializable
data class DevServiceHealth(
    val id: String = "",
    val label: String = "",
    val status: String = "unknown",
    val latencyMs: Long? = null,
    val detail: String = "",
)

@Serializable
data class DevHealthResponse(
    val overall: String = "unknown",
    val environment: String = "",
    val appVersion: String = "",
    val checkedAt: String = "",
    val unresolvedCriticalErrors: Int = 0,
    val unresolvedTotalErrors: Int = 0,
    val mfaConfigured: Boolean = false,
    val services: List<DevServiceHealth> = emptyList(),
)

// 2. Step-up verification
@Serializable
data class DevStepUpRequest(
    val method: String,
    val code: String? = null,
)

@Serializable
data class DevStepUpResponse(
    val ok: Boolean = false,
    val token: String = "",
    val method: String = "",
    val expiresAt: String = "",
    val mfaConfigured: Boolean = false,
    val error: String? = null,
)

// 3. Config & Secrets
@Serializable
data class DevConfigEntry(
    val configKey: String = "",
    val key: String = "",
    val environment: String = "uat",
    val category: String = "",
    val isSecret: Boolean = true,
    val maskedPreview: String = "",
    val source: String = "unset",
    val requiresRestart: Boolean = false,
    val isEnabled: Boolean = true,
    val version: Int = 1,
    val description: String = "",
    val updatedAt: String = "",
) {
    val effectiveKey: String get() = configKey.ifBlank { key }
    val isStoredInDatabase: Boolean get() = source == "database" || source == "encrypted_store"
    val isUnset: Boolean get() = source == "unset" || source == "missing"
}

@Serializable
data class DevConfigListResponse(
    val environment: String = "uat",
    val masterKeyPersistent: Boolean = false,
    val masterKeySource: String = "ephemeral",
    val entries: List<DevConfigEntry> = emptyList(),
)

@Serializable
data class DevConfigUpsertRequest(
    val key: String,
    val environment: String,
    val value: String,
    val category: String,
    val isSecret: Boolean,
    val description: String = "",
    val requiresRestart: Boolean = false,
)

@Serializable
data class DevConfigPatchRequest(
    val key: String,
    val environment: String,
    val action: String,
    val isEnabled: Boolean? = null,
    val targetVersion: Int? = null,
)

@Serializable
data class DevConfigTestRequest(
    val integration: String,
)

@Serializable
data class DevConfigTestResponse(
    val ok: Boolean = false,
    val status: String = "unknown",
    val latencyMs: Long? = null,
    val message: String = "",
)

@Serializable
data class DevActionResponse(
    val ok: Boolean = false,
    val message: String? = null,
    val error: String? = null,
)

// 4. Database
@Serializable
data class DevTableInfo(
    val tableName: String = "",
    val estimatedRows: Long = 0,
    val totalBytes: Long = 0,
    val columnCount: Int = 0,
    val rlsEnabled: Boolean = false,
)

@Serializable
data class DevDatabaseTablesResponse(
    val tables: List<DevTableInfo> = emptyList(),
)

@Serializable
data class DevOrphanCheck(
    val name: String = "",
    val sourceTable: String = "",
    val targetTable: String = "",
    val orphanCount: Long = 0,
    val status: String = "",
    val note: String? = null,
    // Legacy/fallback aliases if echoed
    val label: String = "",
    val count: Long = 0,
    val detail: String = "",
) {
    val effectiveLabel: String get() = name.ifBlank { label }
    val effectiveCount: Long get() = if (name.isNotBlank() || sourceTable.isNotBlank()) orphanCount else count
    val effectiveDetail: String get() = buildString {
        if (sourceTable.isNotBlank() || targetTable.isNotBlank()) {
            append(sourceTable)
            if (targetTable.isNotBlank()) append(" -> ").append(targetTable)
        }
        val extra = note?.takeIf { it.isNotBlank() } ?: detail.takeIf { it.isNotBlank() }
        if (extra != null) {
            if (isNotEmpty()) append(" · ")
            append(extra)
        }
    }
}

@Serializable
data class DevDatabaseOrphansResponse(
    val checkedAt: String = "",
    val totalOrphans: Long = 0,
    val checks: List<DevOrphanCheck> = emptyList(),
)

@Serializable
data class DevDatabaseSchemaResponse(
    val table: String = "",
    val tableName: String = "",
    val columns: List<JsonObject> = emptyList(),
    val primaryKeys: List<JsonElement> = emptyList(),
    val foreignKeys: List<JsonElement> = emptyList(),
    val indexes: List<JsonElement> = emptyList(),
    val constraints: List<JsonElement> = emptyList(),
)

@Serializable
data class DevMigrationInfo(
    val version: String = "",
    val name: String = "",
)

@Serializable
data class DevDatabaseMigrationsResponse(
    val migrations: List<DevMigrationInfo> = emptyList(),
)

@Serializable
data class DevDatabaseQueryRequest(
    val sql: String,
    val limit: Int = 50,
)

@Serializable
data class DevDatabaseQueryResponse(
    val rows: List<JsonObject> = emptyList(),
    val rowCount: Int = 0,
    val truncated: Boolean = false,
    val durationMs: Long = 0,
    val error: String? = null,
)

// 5. Environments & Deployments
@Serializable
data class DevDeploymentInfo(
    val id: String = "",
    val url: String = "",
    val state: String = "",
    val target: String = "",
    val createdAt: String = "",
    val commitMessage: String = "",
)

@Serializable
data class DevEnvironmentsResponse(
    val currentEnvironment: String = "",
    val appVersion: String = "",
    val nodeVersion: String = "",
    val nextVersion: String = "",
    val vercelConfigured: Boolean = false,
    val deployments: List<DevDeploymentInfo> = emptyList(),
)

// 6. Errors & Observability
@Serializable
data class DevErrorEntry(
    val id: String = "",
    val correlationId: String = "",
    val environment: String = "",
    val severity: String = "error",
    val errorType: String = "",
    val message: String = "",
    val component: String = "",
    val route: String = "",
    val stackTrace: String = "",
    val occurrences: Int = 1,
    val status: String = "open",
    val lastSeenAt: String = "",
)

@Serializable
data class DevErrorsResponse(
    val errors: List<DevErrorEntry> = emptyList(),
    val page: DevPageInfo? = null,
)

@Serializable
data class DevErrorPatchRequest(
    val id: String,
    val status: String,
)

@Serializable
data class DevErrorTestRequest(
    val action: String = "test_error",
    val message: String,
)

// 7. Audit Logs
@Serializable
data class DevAuditLogEntry(
    val id: String = "",
    val actorEmail: String = "",
    val action: String = "",
    val targetType: String = "",
    val targetId: String = "",
    val environment: String = "",
    val outcome: String = "",
    val correlationId: String = "",
    val createdAt: String = "",
)

@Serializable
data class DevAuditResponse(
    val logs: List<DevAuditLogEntry> = emptyList(),
    val page: DevPageInfo? = null,
)

// 8. Impersonation & lean user picker
@Serializable
data class ImpersonationSession(
    val id: String = "",
    val superAdminUid: String = "",
    val superAdminEmail: String = "",
    val targetUserId: String = "",
    val targetUserEmail: String? = null,
    val targetUserName: String = "",
    val targetUserRole: String = "",
    val targetUserType: String = "staff",
    val schoolId: String = "",
    val reason: String = "",
    val status: String = "active",
    val startedAt: String = "",
    val expiresAt: String = "",
    val endedAt: String? = null,
    val durationSeconds: Long? = null,
)

@Serializable
data class ImpersonationStateResponse(
    val activeSession: ImpersonationSession? = null,
    val sessions: List<ImpersonationSession> = emptyList(),
    val warnings: List<String> = emptyList(),
)

@Serializable
data class ImpersonationActionRequest(
    val action: String,
    val targetUserId: String? = null,
    val targetUserType: String? = null,
    val schoolId: String? = null,
    val reason: String? = null,
    val sessionId: String? = null,
)

@Serializable
data class SuperAdminPickerUser(
    val id: String = "",
    val schoolId: String = "",
    val email: String? = null,
    val displayName: String = "",
    val role: String = "",
    val approvalStatus: String = "",
    val isSuperAdmin: Boolean = false,
)

@Serializable
data class SuperAdminPickerStudent(
    val id: String = "",
    val schoolId: String = "",
    val loginId: String = "",
    val name: String = "",
    val className: String = "",
    val section: String = "",
    val status: String = "",
)

@Serializable
data class SuperAdminUsersResponse(
    val users: List<SuperAdminPickerUser> = emptyList(),
    val students: List<SuperAdminPickerStudent> = emptyList(),
    val totalUsers: Int = 0,
    val totalStudents: Int = 0,
    val warnings: List<String> = emptyList(),
    val page: DevPageInfo? = null,
)

@Serializable
data class DevDatabaseHealthResponse(
    val status: String = "",
    val overall: String = "",
    val detail: String = "",
    val latencyMs: Long? = null,
    val databaseSize: String = "",
    val activeConnections: Int? = null,
    val version: String = "",
    val extra: JsonElement? = null,
)
