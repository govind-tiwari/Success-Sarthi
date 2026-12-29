package com.successsarthi.app.data.repository

import com.successsarthi.app.data.model.DevActionResponse
import com.successsarthi.app.data.model.DevAuditResponse
import com.successsarthi.app.data.model.DevConfigListResponse
import com.successsarthi.app.data.model.DevConfigPatchRequest
import com.successsarthi.app.data.model.DevConfigTestRequest
import com.successsarthi.app.data.model.DevConfigTestResponse
import com.successsarthi.app.data.model.DevConfigUpsertRequest
import com.successsarthi.app.data.model.DevDatabaseMigrationsResponse
import com.successsarthi.app.data.model.DevDatabaseOrphansResponse
import com.successsarthi.app.data.model.DevDatabaseQueryRequest
import com.successsarthi.app.data.model.DevDatabaseQueryResponse
import com.successsarthi.app.data.model.DevDatabaseTablesResponse
import com.successsarthi.app.data.model.DevEnvironmentsResponse
import com.successsarthi.app.data.model.DevErrorPatchRequest
import com.successsarthi.app.data.model.DevErrorTestRequest
import com.successsarthi.app.data.model.DevErrorsResponse
import com.successsarthi.app.data.model.DevHealthResponse
import com.successsarthi.app.data.model.DevStepUpRequest
import com.successsarthi.app.data.model.DevStepUpResponse
import com.successsarthi.app.data.model.ImpersonationActionRequest
import com.successsarthi.app.data.model.ImpersonationStateResponse
import com.successsarthi.app.data.model.StepUpRequiredException
import com.successsarthi.app.data.model.SuperAdminUsersResponse
import com.successsarthi.app.data.network.ApiClient
import com.successsarthi.app.data.network.ApiException
import kotlinx.serialization.json.JsonObject
import java.net.URLEncoder

/**
 * Developer Control Plane API client.
 * Never caches secret configuration values or step-up tokens to local storage.
 */
class DeveloperRepository(
    private val apiClient: ApiClient,
) {
    private val json = apiClient.json

    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")

    private fun stepUpHeaders(stepUpToken: String?): Map<String, String> =
        if (!stepUpToken.isNullOrBlank()) mapOf(STEP_UP_HEADER to stepUpToken) else emptyMap()

    private inline fun <T> mapStepUpError(block: () -> T): T {
        try {
            return block()
        } catch (e: ApiException) {
            if (e.statusCode == HTTP_PRECONDITION_REQUIRED) {
                throw StepUpRequiredException(e.message)
            }
            throw e
        }
    }

    // 1. Health
    suspend fun getHealth(bearerToken: String): DevHealthResponse = mapStepUpError {
        val raw = apiClient.get("/api/developer/health", bearerToken = bearerToken)
        json.decodeFromString(DevHealthResponse.serializer(), raw)
    }

    // 2. Step-Up Verification
    suspend fun verifyStepUp(
        bearerToken: String,
        method: String,
        code: String? = null,
    ): DevStepUpResponse {
        val body = json.encodeToString(
            DevStepUpRequest.serializer(),
            DevStepUpRequest(method = method, code = code?.takeIf { it.isNotBlank() }),
        )
        val raw = apiClient.post("/api/developer/security/step-up", body, bearerToken = bearerToken)
        return json.decodeFromString(DevStepUpResponse.serializer(), raw)
    }

    // 3. Config & Secrets
    suspend fun listConfig(
        bearerToken: String,
        env: String,
        stepUpToken: String? = null,
    ): DevConfigListResponse = mapStepUpError {
        val raw = apiClient.get(
            "/api/developer/config?env=${enc(env)}",
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevConfigListResponse.serializer(), raw)
    }

    suspend fun upsertConfig(
        bearerToken: String,
        stepUpToken: String?,
        request: DevConfigUpsertRequest,
    ): DevActionResponse = mapStepUpError {
        val body = json.encodeToString(DevConfigUpsertRequest.serializer(), request)
        val raw = apiClient.post(
            "/api/developer/config",
            body,
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevActionResponse.serializer(), raw)
    }

    suspend fun patchConfig(
        bearerToken: String,
        stepUpToken: String?,
        request: DevConfigPatchRequest,
    ): DevActionResponse = mapStepUpError {
        val body = json.encodeToString(DevConfigPatchRequest.serializer(), request)
        val raw = apiClient.patch(
            "/api/developer/config",
            body,
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevActionResponse.serializer(), raw)
    }

    suspend fun deleteConfig(
        bearerToken: String,
        stepUpToken: String?,
        key: String,
        env: String,
    ): DevActionResponse = mapStepUpError {
        val raw = apiClient.delete(
            "/api/developer/config?key=${enc(key)}&env=${enc(env)}",
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevActionResponse.serializer(), raw)
    }

    suspend fun testIntegration(
        bearerToken: String,
        stepUpToken: String?,
        integration: String,
    ): DevConfigTestResponse = mapStepUpError {
        val body = json.encodeToString(
            DevConfigTestRequest.serializer(),
            DevConfigTestRequest(integration = integration),
        )
        val raw = apiClient.post(
            "/api/developer/config/test",
            body,
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevConfigTestResponse.serializer(), raw)
    }

    // 4. Database
    suspend fun getDatabaseHealthRaw(
        bearerToken: String,
        stepUpToken: String? = null,
    ): JsonObject = mapStepUpError {
        val raw = apiClient.get(
            "/api/developer/database?action=health",
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.parseToJsonElement(raw) as? JsonObject ?: JsonObject(emptyMap())
    }

    suspend fun getDatabaseTables(
        bearerToken: String,
        stepUpToken: String? = null,
    ): DevDatabaseTablesResponse = mapStepUpError {
        val raw = apiClient.get(
            "/api/developer/database?action=tables",
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevDatabaseTablesResponse.serializer(), raw)
    }

    suspend fun getDatabaseSchemaRaw(
        bearerToken: String,
        stepUpToken: String? = null,
        table: String? = null,
    ): String = mapStepUpError {
        val path = if (!table.isNullOrBlank()) {
            "/api/developer/database?action=schema&table=${enc(table.trim())}"
        } else {
            "/api/developer/database?action=schema"
        }
        apiClient.get(
            path,
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
    }

    suspend fun getDatabaseOrphans(
        bearerToken: String,
        stepUpToken: String? = null,
    ): DevDatabaseOrphansResponse = mapStepUpError {
        val raw = apiClient.get(
            "/api/developer/database?action=orphans",
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevDatabaseOrphansResponse.serializer(), raw)
    }

    suspend fun getDatabaseMigrations(
        bearerToken: String,
        stepUpToken: String? = null,
    ): DevDatabaseMigrationsResponse = mapStepUpError {
        val raw = apiClient.get(
            "/api/developer/database?action=migrations",
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevDatabaseMigrationsResponse.serializer(), raw)
    }

    suspend fun runReadOnlyQuery(
        bearerToken: String,
        stepUpToken: String?,
        sql: String,
        limit: Int = 50,
    ): DevDatabaseQueryResponse = mapStepUpError {
        val body = json.encodeToString(
            DevDatabaseQueryRequest.serializer(),
            DevDatabaseQueryRequest(sql = sql, limit = limit),
        )
        val raw = apiClient.post(
            "/api/developer/database/query",
            body,
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevDatabaseQueryResponse.serializer(), raw)
    }

    // 5. Environments
    suspend fun getEnvironments(bearerToken: String): DevEnvironmentsResponse = mapStepUpError {
        val raw = apiClient.get("/api/developer/environments", bearerToken = bearerToken)
        json.decodeFromString(DevEnvironmentsResponse.serializer(), raw)
    }

    // 6. Errors
    suspend fun getErrors(
        bearerToken: String,
        status: String = "open",
        severity: String = "",
        env: String = "",
        limit: Int = 25,
        offset: Int = 0,
    ): DevErrorsResponse = mapStepUpError {
        val safeLimit = limit.coerceIn(1, 100)
        val safeOffset = offset.coerceAtLeast(0)
        val query = buildList {
            if (status.isNotBlank()) add("status=${enc(status)}")
            if (severity.isNotBlank()) add("severity=${enc(severity)}")
            if (env.isNotBlank()) add("env=${enc(env)}")
            add("limit=$safeLimit")
            add("offset=$safeOffset")
        }.joinToString("&")
        val raw = apiClient.get("/api/developer/errors?$query", bearerToken = bearerToken)
        json.decodeFromString(DevErrorsResponse.serializer(), raw)
    }

    suspend fun updateErrorStatus(
        bearerToken: String,
        stepUpToken: String?,
        id: String,
        status: String,
    ): DevActionResponse = mapStepUpError {
        val body = json.encodeToString(
            DevErrorPatchRequest.serializer(),
            DevErrorPatchRequest(id = id, status = status),
        )
        val raw = apiClient.patch(
            "/api/developer/errors",
            body,
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevActionResponse.serializer(), raw)
    }

    suspend fun sendTestError(
        bearerToken: String,
        stepUpToken: String?,
        message: String,
    ): DevActionResponse = mapStepUpError {
        val body = json.encodeToString(
            DevErrorTestRequest.serializer(),
            DevErrorTestRequest(action = "test_error", message = message),
        )
        val raw = apiClient.post(
            "/api/developer/errors",
            body,
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(DevActionResponse.serializer(), raw)
    }

    // 7. Audit
    suspend fun getAuditLogs(
        bearerToken: String,
        env: String = "",
        outcome: String = "",
        limit: Int = 25,
        offset: Int = 0,
    ): DevAuditResponse = mapStepUpError {
        val safeLimit = limit.coerceIn(1, 100)
        val safeOffset = offset.coerceAtLeast(0)
        val query = buildList {
            if (env.isNotBlank()) add("env=${enc(env)}")
            if (outcome.isNotBlank()) add("outcome=${enc(outcome)}")
            add("limit=$safeLimit")
            add("offset=$safeOffset")
        }.joinToString("&")
        val raw = apiClient.get("/api/developer/audit?$query", bearerToken = bearerToken)
        json.decodeFromString(DevAuditResponse.serializer(), raw)
    }

    // 8. Impersonation & lean user picker
    suspend fun getImpersonationState(
        bearerToken: String,
        stepUpToken: String? = null,
    ): ImpersonationStateResponse = mapStepUpError {
        val raw = apiClient.get(
            "/api/super-admin/impersonate",
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(ImpersonationStateResponse.serializer(), raw)
    }

    suspend fun impersonateAction(
        bearerToken: String,
        stepUpToken: String?,
        request: ImpersonationActionRequest,
    ): ImpersonationStateResponse = mapStepUpError {
        val body = json.encodeToString(ImpersonationActionRequest.serializer(), request)
        val raw = apiClient.post(
            "/api/super-admin/impersonate",
            body,
            bearerToken = bearerToken,
            extraHeaders = stepUpHeaders(stepUpToken),
        )
        json.decodeFromString(ImpersonationStateResponse.serializer(), raw)
    }

    suspend fun searchPickerUsers(
        bearerToken: String,
        query: String,
        limit: Int = 25,
        offset: Int = 0,
    ): SuperAdminUsersResponse = mapStepUpError {
        val safeLimit = limit.coerceIn(1, 100)
        val safeOffset = offset.coerceAtLeast(0)
        val params = buildList {
            if (query.isNotBlank()) add("q=${enc(query.trim())}")
            add("limit=$safeLimit")
            add("offset=$safeOffset")
        }.joinToString("&")
        val raw = apiClient.get("/api/super-admin/users?$params", bearerToken = bearerToken)
        json.decodeFromString(SuperAdminUsersResponse.serializer(), raw)
    }

    companion object {
        const val STEP_UP_HEADER = "x-dev-stepup-token"
        const val HTTP_PRECONDITION_REQUIRED = 428
    }
}
