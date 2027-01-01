package com.successsarthi.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.automirrored.outlined.NavigateBefore
import androidx.compose.material.icons.automirrored.outlined.NavigateNext
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.BugReport
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.HealthAndSafety
import androidx.compose.material.icons.outlined.Speed
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.LockOpen
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Restore
import androidx.compose.material.icons.outlined.RocketLaunch
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Storage
import androidx.compose.material.icons.outlined.SupervisorAccount
import androidx.compose.material.icons.outlined.Terminal
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.successsarthi.app.data.model.DevAuditLogEntry
import com.successsarthi.app.data.model.DevConfigEntry
import com.successsarthi.app.data.model.DevConfigListResponse
import com.successsarthi.app.data.model.DevConfigPatchRequest
import com.successsarthi.app.data.model.DevConfigTestResponse
import com.successsarthi.app.data.model.DevConfigUpsertRequest
import com.successsarthi.app.data.model.DevDatabaseQueryResponse
import com.successsarthi.app.data.model.DevEnvironmentsResponse
import com.successsarthi.app.data.model.DevErrorEntry
import com.successsarthi.app.data.model.DevHealthResponse
import com.successsarthi.app.data.model.DevMigrationInfo
import com.successsarthi.app.data.model.DevOrphanCheck
import com.successsarthi.app.data.model.DevPageInfo
import com.successsarthi.app.data.model.DevTableInfo
import com.successsarthi.app.data.model.ImpersonationActionRequest
import com.successsarthi.app.data.model.ImpersonationStateResponse
import com.successsarthi.app.data.model.StepUpRequiredException
import com.successsarthi.app.data.model.SuperAdminUsersResponse
import com.successsarthi.app.BuildConfig
import com.successsarthi.app.data.network.ApiClient
import com.successsarthi.app.data.network.HttpAttemptMetrics
import com.successsarthi.app.data.repository.DeveloperRepository
import com.successsarthi.app.ui.components.ErpListSkeleton
import com.successsarthi.app.ui.components.SarthiConfirmBottomSheet
import com.successsarthi.app.ui.components.SarthiModalSheet
import com.successsarthi.app.ui.components.leftEdgeSwipeBack
import com.successsarthi.app.ui.theme.JetBrainsMonoFont
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

private object DevPalette {
    val Canvas = Color(0xFF0B1120)
    val Surface = Color(0xFF111827)
    val SurfaceElevated = Color(0xFF172033)
    val Border = Color(0xFF263248)
    val Ink = Color(0xFFF1F5F9)
    val InkMuted = Color(0xFF94A3B8)
    val Accent = Color(0xFF38BDF8)
    val OnAccent = Color(0xFF082F49)
    val HealthyBg = Color(0xFF064E3B)
    val HealthyFg = Color(0xFF6EE7B7)
    val WarnBg = Color(0xFF78350F)
    val WarnFg = Color(0xFFFDE68A)
    val WarnBorder = Color(0xFFF59E0B)
    val ProdBg = Color(0xFF7F1D1D)
    val ProdFg = Color(0xFFFECACA)
    val ProdBorder = Color(0xFFEF4444)
    val NeutralBg = Color(0xFF1E293B)
    val NeutralFg = Color(0xFFCBD5E1)
    val UatBlueBg = Color(0xFF1E3A5F)
    val UatBlueFg = Color(0xFF93C5FD)
}

private enum class DevTab(val label: String, val icon: ImageVector) {
    HEALTH("Health", Icons.Outlined.HealthAndSafety),
    CONFIG("Config", Icons.Outlined.Tune),
    DATABASE("Database", Icons.Outlined.Storage),
    ENVS("Envs", Icons.Outlined.RocketLaunch),
    ERRORS("Errors", Icons.Outlined.BugReport),
    IMPERSONATE("Impersonate", Icons.Outlined.SupervisorAccount),
    AUDIT("Audit", Icons.Outlined.History),
    PERFORMANCE("Performance", Icons.Outlined.Speed),
}

private enum class DbSubTab(val label: String) {
    TABLES("Tables"),
    ORPHANS("Orphans"),
    MIGRATIONS("Migrations"),
    QUERY("SQL"),
    SCHEMA("Schema"),
}

private data class ImpersonateTargetSelection(
    val targetUserId: String,
    val targetUserType: String,
    val schoolId: String,
    val label: String,
    val subtitle: String,
)

private val KNOWN_INTEGRATIONS = listOf(
    "supabase", "r2", "fcm", "resend", "gemini", "vercel", "firebase"
)

private const val DEFAULT_PAGE_SIZE = 25

@Composable
fun DeveloperControlPlaneScreen(
    apiBaseUrl: String,
    buildEnvironment: String,
    idToken: String,
    onClose: () -> Unit,
    onSignOut: (() -> Unit)? = null,
) {
    val repository = remember(apiBaseUrl) {
        DeveloperRepository(ApiClient(baseUrl = apiBaseUrl))
    }
    val scope = rememberCoroutineScope()

    var activeTab by remember { mutableStateOf(DevTab.HEALTH) }
    var isLoading by remember { mutableStateOf(false) }
    var feedbackMessage by remember { mutableStateOf<String?>(null) }
    var feedbackIsError by remember { mutableStateOf(false) }
    var showSignOutDialog by remember { mutableStateOf(false) }

    // Ephemeral in-memory step-up session (never persisted to disk!)
    var stepUpToken by remember { mutableStateOf<String?>(null) }
    var stepUpExpiresAt by remember { mutableStateOf<String?>(null) }
    var mfaConfigured by remember { mutableStateOf(false) }
    var showStepUpDialog by remember { mutableStateOf(false) }
    var stepUpBusy by remember { mutableStateOf(false) }
    var stepUpError by remember { mutableStateOf<String?>(null) }
    var pendingStepUpRetry by remember { mutableStateOf<(() -> Unit)?>(null) }

    // 1. Health state
    var health by remember { mutableStateOf<DevHealthResponse?>(null) }
    var perfRefreshTick by remember { mutableIntStateOf(0) }
    var healthPingMs by remember { mutableStateOf<Long?>(null) }
    var healthPingError by remember { mutableStateOf<String?>(null) }
    var dbPingMs by remember { mutableStateOf<Long?>(null) }
    var dbPingError by remember { mutableStateOf<String?>(null) }

    // 2. Config state
    var configEnv by remember {
        mutableStateOf(if (buildEnvironment.equals("production", ignoreCase = true)) "production" else "uat")
    }
    var configData by remember { mutableStateOf<DevConfigListResponse?>(null) }
    var integrationTestResults by remember { mutableStateOf<Map<String, DevConfigTestResponse>>(emptyMap()) }
    var testingIntegration by remember { mutableStateOf<String?>(null) }
    var showUpsertConfigDialog by remember { mutableStateOf(false) }
    var editingConfigEntry by remember { mutableStateOf<DevConfigEntry?>(null) }
    var rollbackEntry by remember { mutableStateOf<DevConfigEntry?>(null) }
    var deleteEntry by remember { mutableStateOf<DevConfigEntry?>(null) }

    // 3. Database state
    var dbSubTab by remember { mutableStateOf(DbSubTab.TABLES) }
    var dbTables by remember { mutableStateOf<List<DevTableInfo>>(emptyList()) }
    var dbOrphans by remember { mutableStateOf<List<DevOrphanCheck>>(emptyList()) }
    var dbMigrations by remember { mutableStateOf<List<DevMigrationInfo>>(emptyList()) }
    var dbSchemaTable by remember { mutableStateOf("") }
    var dbSchemaRaw by remember { mutableStateOf("") }
    var dbOrphansTotal by remember { mutableStateOf<Long?>(null) }
    var dbOrphansCheckedAt by remember { mutableStateOf("") }
    var dbQuerySql by remember { mutableStateOf("") }
    var dbQueryLimit by remember { mutableIntStateOf(50) }
    var dbQueryResult by remember { mutableStateOf<DevDatabaseQueryResponse?>(null) }
    var dbHealthJson by remember { mutableStateOf<JsonObject?>(null) }

    // 4. Environments state
    var envs by remember { mutableStateOf<DevEnvironmentsResponse?>(null) }

    // 5. Errors state
    var errorStatusFilter by remember { mutableStateOf("open") }
    var errorSeverityFilter by remember { mutableStateOf("") }
    var errorEnvFilter by remember { mutableStateOf("") }
    var errorOffset by remember { mutableIntStateOf(0) }
    var errorPageInfo by remember { mutableStateOf<DevPageInfo?>(null) }
    var errorsList by remember { mutableStateOf<List<DevErrorEntry>>(emptyList()) }
    var showTestErrorDialog by remember { mutableStateOf(false) }

    // 6. Impersonate state
    var impersonationState by remember { mutableStateOf<ImpersonationStateResponse?>(null) }
    var pickerQuery by remember { mutableStateOf("") }
    var pickerOffset by remember { mutableIntStateOf(0) }
    var pickerPageInfo by remember { mutableStateOf<DevPageInfo?>(null) }
    var pickerResults by remember { mutableStateOf<SuperAdminUsersResponse?>(null) }
    var pickerTarget by remember { mutableStateOf<ImpersonateTargetSelection?>(null) }

    // 7. Audit state
    var auditEnvFilter by remember { mutableStateOf("") }
    var auditOutcomeFilter by remember { mutableStateOf("") }
    var auditOffset by remember { mutableIntStateOf(0) }
    var auditPageInfo by remember { mutableStateOf<DevPageInfo?>(null) }
    var auditLogs by remember { mutableStateOf<List<DevAuditLogEntry>>(emptyList()) }

    fun setNotice(msg: String, isError: Boolean = false) {
        feedbackMessage = msg
        feedbackIsError = isError
    }

    fun runWithHandling(
        retryOnStepUp: (() -> Unit)? = null,
        block: suspend () -> Unit,
    ) {
        scope.launch {
            isLoading = true
            feedbackMessage = null
            try {
                block()
            } catch (e: StepUpRequiredException) {
                stepUpToken = null
                stepUpExpiresAt = null
                stepUpError = e.message
                pendingStepUpRetry = retryOnStepUp
                showStepUpDialog = true
            } catch (e: Exception) {
                setNotice(e.message ?: "Request failed.", isError = true)
            } finally {
                isLoading = false
            }
        }
    }

    fun loadHealth() { runWithHandling(retryOnStepUp = { loadHealth() }) {
        val resp = repository.getHealth(idToken)
        health = resp
        mfaConfigured = resp.mfaConfigured
    } }

    fun loadPerformance() { runWithHandling(retryOnStepUp = { loadPerformance() }) {
        val healthStart = System.nanoTime()
        try {
            val resp = repository.getHealth(idToken)
            health = resp
            mfaConfigured = resp.mfaConfigured
            healthPingMs = (System.nanoTime() - healthStart) / 1_000_000L
            healthPingError = null
        } catch (e: Exception) {
            healthPingMs = (System.nanoTime() - healthStart) / 1_000_000L
            healthPingError = e.message ?: "Health ping failed"
            throw e
        }
        val dbStart = System.nanoTime()
        try {
            dbHealthJson = repository.getDatabaseHealthRaw(idToken, stepUpToken)
            dbPingMs = (System.nanoTime() - dbStart) / 1_000_000L
            dbPingError = null
        } catch (e: StepUpRequiredException) {
            dbPingMs = (System.nanoTime() - dbStart) / 1_000_000L
            dbPingError = "Step-up required for database health"
        } catch (e: Exception) {
            dbPingMs = (System.nanoTime() - dbStart) / 1_000_000L
            dbPingError = e.message ?: "Database ping failed"
        }
        perfRefreshTick += 1
    } }

    fun loadConfig(targetEnv: String = configEnv) { runWithHandling(retryOnStepUp = { loadConfig(targetEnv) }) {
        configData = repository.listConfig(idToken, targetEnv, stepUpToken)
    } }

    fun loadDatabase(sub: DbSubTab = dbSubTab) { runWithHandling(retryOnStepUp = { loadDatabase(sub) }) {
        when (sub) {
            DbSubTab.TABLES -> {
                dbHealthJson = runCatching { repository.getDatabaseHealthRaw(idToken, stepUpToken) }.getOrNull()
                dbTables = repository.getDatabaseTables(idToken, stepUpToken).tables
            }
            DbSubTab.ORPHANS -> {
                val res = repository.getDatabaseOrphans(idToken, stepUpToken)
                dbOrphans = res.checks
                dbOrphansTotal = res.totalOrphans
                dbOrphansCheckedAt = res.checkedAt
            }
            DbSubTab.MIGRATIONS -> {
                dbMigrations = repository.getDatabaseMigrations(idToken, stepUpToken).migrations
            }
            DbSubTab.SCHEMA -> {
                val table = dbSchemaTable.ifBlank { dbTables.firstOrNull()?.tableName.orEmpty() }
                dbSchemaTable = table
                dbSchemaRaw = repository.getDatabaseSchemaRaw(idToken, stepUpToken, table = table.ifBlank { null })
            }
            DbSubTab.QUERY -> Unit
        }
    } }

    fun loadEnvs() { runWithHandling(retryOnStepUp = { loadEnvs() }) {
        envs = repository.getEnvironments(idToken)
    } }

    fun loadErrors(offset: Int = errorOffset) { runWithHandling(retryOnStepUp = { loadErrors(offset) }) {
        val safeOffset = offset.coerceAtLeast(0)
        val resp = repository.getErrors(
            bearerToken = idToken,
            status = errorStatusFilter,
            severity = errorSeverityFilter,
            env = errorEnvFilter,
            limit = DEFAULT_PAGE_SIZE,
            offset = safeOffset,
        )
        errorsList = resp.errors
        errorOffset = resp.page?.offset ?: safeOffset
        errorPageInfo = resp.page ?: DevPageInfo(
            limit = DEFAULT_PAGE_SIZE,
            offset = safeOffset,
            hasMore = false,
            nextOffset = null,
        )
    } }

    fun loadImpersonation() { runWithHandling(retryOnStepUp = { loadImpersonation() }) {
        impersonationState = repository.getImpersonationState(idToken, stepUpToken)
    } }

    fun searchPicker(offset: Int = pickerOffset) { runWithHandling(retryOnStepUp = { searchPicker(offset) }) {
        val safeOffset = offset.coerceAtLeast(0)
        val resp = repository.searchPickerUsers(
            bearerToken = idToken,
            query = pickerQuery,
            limit = DEFAULT_PAGE_SIZE,
            offset = safeOffset,
        )
        pickerResults = resp
        pickerOffset = resp.page?.offset ?: safeOffset
        pickerPageInfo = resp.page ?: DevPageInfo(
            limit = DEFAULT_PAGE_SIZE,
            offset = safeOffset,
            hasMore = false,
            nextOffset = null,
        )
    } }

    fun loadAudit(offset: Int = auditOffset) { runWithHandling(retryOnStepUp = { loadAudit(offset) }) {
        val safeOffset = offset.coerceAtLeast(0)
        val resp = repository.getAuditLogs(
            bearerToken = idToken,
            env = auditEnvFilter,
            outcome = auditOutcomeFilter,
            limit = DEFAULT_PAGE_SIZE,
            offset = safeOffset,
        )
        auditLogs = resp.logs
        auditOffset = resp.page?.offset ?: safeOffset
        auditPageInfo = resp.page ?: DevPageInfo(
            limit = DEFAULT_PAGE_SIZE,
            offset = safeOffset,
            hasMore = false,
            nextOffset = null,
        )
    } }

    fun refreshCurrentTab() {
        when (activeTab) {
            DevTab.HEALTH -> loadHealth()
            DevTab.CONFIG -> loadConfig()
            DevTab.DATABASE -> loadDatabase()
            DevTab.ENVS -> loadEnvs()
            DevTab.ERRORS -> loadErrors()
            DevTab.IMPERSONATE -> {
                loadImpersonation()
                searchPicker()
            }
            DevTab.AUDIT -> loadAudit()
            DevTab.PERFORMANCE -> loadPerformance()
        }
    }

    LaunchedEffect(activeTab) {
        if (health == null && activeTab != DevTab.HEALTH) {
            runCatching { repository.getHealth(idToken) }.onSuccess {
                health = it
                mfaConfigured = it.mfaConfigured
            }
        }
        refreshCurrentTab()
    }

    val effectiveEnv = (health?.environment ?: envs?.currentEnvironment ?: buildEnvironment)
        .trim().lowercase().ifBlank { "uat" }

    Scaffold(
        modifier = Modifier.leftEdgeSwipeBack(onBack = onClose),
        containerColor = DevPalette.Canvas,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            Surface(color = DevPalette.Surface, shadowElevation = 2.dp) {
                Column(modifier = Modifier.windowInsetsPadding(WindowInsets.statusBars)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 4.dp, end = 6.dp, top = 8.dp, bottom = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        IconButton(onClick = onClose) {
                            Icon(Icons.Outlined.Close, contentDescription = "Close Dev Plane", tint = DevPalette.Ink)
                        }
                        Icon(
                            Icons.Outlined.Terminal,
                            contentDescription = null,
                            tint = DevPalette.Accent,
                            modifier = Modifier.size(20.dp),
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                Text(
                                    text = "Dev Control Plane",
                                    style = MaterialTheme.typography.titleMedium,
                                    color = DevPalette.Ink,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                DevEnvPill(env = effectiveEnv)
                            }
                            Text(
                                text = buildString {
                                    append("v")
                                    append(health?.appVersion?.ifBlank { envs?.appVersion ?: "1.0.0" } ?: "1.0.0")
                                    if (!stepUpToken.isNullOrBlank()) {
                                        append(" · Step-Up Active")
                                    } else {
                                        append(" · Locked")
                                    }
                                },
                                style = MaterialTheme.typography.labelSmall,
                                color = if (!stepUpToken.isNullOrBlank()) DevPalette.HealthyFg else DevPalette.InkMuted,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        IconButton(
                            onClick = {
                                stepUpError = null
                                pendingStepUpRetry = null
                                showStepUpDialog = true
                            },
                        ) {
                            Icon(
                                imageVector = if (!stepUpToken.isNullOrBlank()) Icons.Outlined.LockOpen else Icons.Outlined.Lock,
                                contentDescription = "Step-Up Verification",
                                tint = if (!stepUpToken.isNullOrBlank()) DevPalette.HealthyFg else DevPalette.WarnFg,
                            )
                        }
                        IconButton(onClick = { refreshCurrentTab() }) {
                            Icon(Icons.Outlined.Refresh, contentDescription = "Refresh", tint = DevPalette.Ink)
                        }
                        if (onSignOut != null) {
                            IconButton(onClick = { showSignOutDialog = true }) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Outlined.Logout,
                                    contentDescription = "Sign Out",
                                    tint = DevPalette.ProdFg,
                                )
                            }
                        }
                    }

                    if (isLoading) {
                        LinearProgressIndicator(
                            modifier = Modifier.fillMaxWidth().height(2.dp),
                            color = DevPalette.Accent,
                            trackColor = DevPalette.Border,
                        )
                    } else {
                        HorizontalDivider(color = DevPalette.Border)
                    }

                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(DevTab.entries, key = { it.name }) { tab ->
                            val selected = activeTab == tab
                            FilterChip(
                                selected = selected,
                                onClick = { activeTab = tab },
                                leadingIcon = {
                                    Icon(
                                        imageVector = tab.icon,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp),
                                    )
                                },
                                label = {
                                    Text(
                                        text = tab.label,
                                        style = MaterialTheme.typography.labelMedium,
                                        fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                    )
                                },
                                colors = FilterChipDefaults.filterChipColors(
                                    containerColor = DevPalette.SurfaceElevated,
                                    labelColor = DevPalette.InkMuted,
                                    iconColor = DevPalette.InkMuted,
                                    selectedContainerColor = DevPalette.Accent.copy(alpha = 0.2f),
                                    selectedLabelColor = DevPalette.Accent,
                                    selectedLeadingIconColor = DevPalette.Accent,
                                ),
                                border = FilterChipDefaults.filterChipBorder(
                                    enabled = true,
                                    selected = selected,
                                    borderColor = DevPalette.Border,
                                    selectedBorderColor = DevPalette.Accent,
                                ),
                            )
                        }
                    }
                    HorizontalDivider(color = DevPalette.Border)
                }
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .imePadding(),
        ) {
            feedbackMessage?.let { msg ->
                DevBanner(
                    text = msg,
                    isError = feedbackIsError,
                    onDismiss = { feedbackMessage = null },
                )
            }

            when (activeTab) {
                DevTab.HEALTH -> HealthTabContent(
                    health = health,
                    isLoading = isLoading,
                )
                DevTab.CONFIG -> ConfigTabContent(
                    selectedEnv = configEnv,
                    onSelectEnv = {
                        configEnv = it
                        loadConfig(it)
                    },
                    data = configData,
                    testingIntegration = testingIntegration,
                    testResults = integrationTestResults,
                    onAddKey = {
                        editingConfigEntry = null
                        showUpsertConfigDialog = true
                    },
                    onEditKey = { entry ->
                        editingConfigEntry = entry
                        showUpsertConfigDialog = true
                    },
                    onToggleKey = { entry, enabled ->
                        fun execToggle() {
                            runWithHandling(retryOnStepUp = { execToggle() }) {
                                repository.patchConfig(
                                    idToken,
                                    stepUpToken,
                                    DevConfigPatchRequest(
                                        key = entry.effectiveKey,
                                        environment = entry.environment,
                                        action = "toggle",
                                        isEnabled = enabled,
                                    ),
                                )
                                setNotice("${entry.effectiveKey} ${if (enabled) "enabled" else "disabled"}.")
                                configData = repository.listConfig(idToken, configEnv, stepUpToken)
                            }
                        }
                        execToggle()
                    },
                    onRollbackKey = { rollbackEntry = it },
                    onDeleteKey = { deleteEntry = it },
                    onTestIntegration = { integration ->
                        scope.launch {
                            testingIntegration = integration
                            try {
                                val res = repository.testIntegration(idToken, stepUpToken, integration)
                                integrationTestResults = integrationTestResults + (integration to res)
                            } catch (e: StepUpRequiredException) {
                                stepUpToken = null
                                stepUpError = e.message
                                showStepUpDialog = true
                            } catch (e: Exception) {
                                integrationTestResults = integrationTestResults + (
                                    integration to DevConfigTestResponse(
                                        ok = false,
                                        status = "unavailable",
                                        message = e.message ?: "Test failed",
                                    )
                                )
                            } finally {
                                testingIntegration = null
                            }
                        }
                    },
                )
                DevTab.DATABASE -> DatabaseTabContent(
                    subTab = dbSubTab,
                    onSelectSubTab = {
                        dbSubTab = it
                        if (it != DbSubTab.QUERY) loadDatabase(it)
                    },
                    dbHealth = dbHealthJson,
                    tables = dbTables,
                    orphans = dbOrphans,
                    orphansTotal = dbOrphansTotal,
                    orphansCheckedAt = dbOrphansCheckedAt,
                    migrations = dbMigrations,
                    schemaTable = dbSchemaTable,
                    onSelectSchemaTable = { tbl ->
                        dbSchemaTable = tbl
                        dbSubTab = DbSubTab.SCHEMA
                        runWithHandling {
                            dbSchemaRaw = repository.getDatabaseSchemaRaw(idToken, stepUpToken, table = tbl)
                        }
                    },
                    schemaRaw = dbSchemaRaw,
                    sql = dbQuerySql,
                    onSqlChange = { dbQuerySql = it },
                    limit = dbQueryLimit,
                    onLimitChange = { dbQueryLimit = it },
                    queryResult = dbQueryResult,
                    onRunQuery = {
                        if (dbQuerySql.isBlank()) {
                            setNotice("Enter a read-only SELECT query.", isError = true)
                        } else {
                            fun execQuery() {
                                runWithHandling(retryOnStepUp = { execQuery() }) {
                                    dbQueryResult = repository.runReadOnlyQuery(idToken, stepUpToken, dbQuerySql.trim(), dbQueryLimit)
                                }
                            }
                            execQuery()
                        }
                    },
                )
                DevTab.ENVS -> EnvsTabContent(envs = envs, isLoading = isLoading)
                DevTab.ERRORS -> ErrorsTabContent(
                    statusFilter = errorStatusFilter,
                    onStatusFilter = {
                        errorStatusFilter = it
                        errorOffset = 0
                        loadErrors(offset = 0)
                    },
                    severityFilter = errorSeverityFilter,
                    onSeverityFilter = {
                        errorSeverityFilter = it
                        errorOffset = 0
                        loadErrors(offset = 0)
                    },
                    envFilter = errorEnvFilter,
                    onEnvFilter = {
                        errorEnvFilter = it
                        errorOffset = 0
                        loadErrors(offset = 0)
                    },
                    errors = errorsList,
                    pageInfo = errorPageInfo,
                    currentOffset = errorOffset,
                    pageSize = DEFAULT_PAGE_SIZE,
                    onPreviousPage = {
                        val prev = (errorOffset - DEFAULT_PAGE_SIZE).coerceAtLeast(0)
                        loadErrors(offset = prev)
                    },
                    onNextPage = {
                        val next = errorPageInfo?.nextOffset ?: (errorOffset + DEFAULT_PAGE_SIZE)
                        loadErrors(offset = next)
                    },
                    onUpdateStatus = { err, newStatus ->
                        runWithHandling {
                            repository.updateErrorStatus(idToken, stepUpToken, err.id, newStatus)
                            setNotice("Error marked $newStatus.")
                            val resp = repository.getErrors(
                                bearerToken = idToken,
                                status = errorStatusFilter,
                                severity = errorSeverityFilter,
                                env = errorEnvFilter,
                                limit = DEFAULT_PAGE_SIZE,
                                offset = errorOffset,
                            )
                            errorsList = resp.errors
                            errorPageInfo = resp.page ?: errorPageInfo
                        }
                    },
                    onOpenTestError = { showTestErrorDialog = true },
                )
                DevTab.IMPERSONATE -> ImpersonateTabContent(
                    state = impersonationState,
                    query = pickerQuery,
                    onQueryChange = { pickerQuery = it },
                    onSearch = {
                        pickerOffset = 0
                        searchPicker(offset = 0)
                    },
                    picker = pickerResults,
                    pageInfo = pickerPageInfo,
                    currentOffset = pickerOffset,
                    pageSize = DEFAULT_PAGE_SIZE,
                    onPreviousPage = {
                        val prev = (pickerOffset - DEFAULT_PAGE_SIZE).coerceAtLeast(0)
                        searchPicker(offset = prev)
                    },
                    onNextPage = {
                        val next = pickerPageInfo?.nextOffset ?: (pickerOffset + DEFAULT_PAGE_SIZE)
                        searchPicker(offset = next)
                    },
                    onSelectTarget = { pickerTarget = it },
                    onExitActive = {
                        runWithHandling {
                            impersonationState = repository.impersonateAction(
                                idToken,
                                stepUpToken,
                                ImpersonationActionRequest(action = "exit"),
                            )
                            setNotice("Impersonation session exited.")
                        }
                    },
                    onRevokeSession = { sessionId ->
                        runWithHandling {
                            impersonationState = repository.impersonateAction(
                                idToken,
                                stepUpToken,
                                ImpersonationActionRequest(action = "revoke", sessionId = sessionId),
                            )
                            setNotice("Session $sessionId revoked.")
                        }
                    },
                )
                DevTab.AUDIT -> AuditTabContent(
                    envFilter = auditEnvFilter,
                    onEnvFilter = {
                        auditEnvFilter = it
                        auditOffset = 0
                        loadAudit(offset = 0)
                    },
                    outcomeFilter = auditOutcomeFilter,
                    onOutcomeFilter = {
                        auditOutcomeFilter = it
                        auditOffset = 0
                        loadAudit(offset = 0)
                    },
                    logs = auditLogs,
                    pageInfo = auditPageInfo,
                    currentOffset = auditOffset,
                    pageSize = DEFAULT_PAGE_SIZE,
                    onPreviousPage = {
                        val prev = (auditOffset - DEFAULT_PAGE_SIZE).coerceAtLeast(0)
                        loadAudit(offset = prev)
                    },
                    onNextPage = {
                        val next = auditPageInfo?.nextOffset ?: (auditOffset + DEFAULT_PAGE_SIZE)
                        loadAudit(offset = next)
                    },
                )
                DevTab.PERFORMANCE -> PerformanceTabContent(
                    refreshTick = perfRefreshTick,
                    health = health,
                    healthPingMs = healthPingMs,
                    healthPingError = healthPingError,
                    dbPingMs = dbPingMs,
                    dbPingError = dbPingError,
                    apiBaseUrl = apiBaseUrl,
                    buildEnvironment = buildEnvironment,
                    isLoading = isLoading,
                    onPing = { loadPerformance() },
                    onClearAttempts = {
                        HttpAttemptMetrics.clear()
                        perfRefreshTick += 1
                    },
                )
            }
        }
    }

    if (showStepUpDialog) {
        StepUpDialog(
            mfaConfigured = mfaConfigured,
            busy = stepUpBusy,
            errorText = stepUpError,
            onDismiss = {
                if (!stepUpBusy) {
                    showStepUpDialog = false
                    pendingStepUpRetry = null
                }
            },
            onSubmit = { method, code ->
                scope.launch {
                    stepUpBusy = true
                    stepUpError = null
                    try {
                        val res = repository.verifyStepUp(idToken, method, code)
                        mfaConfigured = res.mfaConfigured
                        if (!res.ok || res.token.isBlank()) {
                            stepUpError = res.error ?: "Step-up verification failed."
                        } else {
                            stepUpToken = res.token
                            stepUpExpiresAt = res.expiresAt
                            showStepUpDialog = false
                            setNotice("Step-up verified (${res.method}).")
                            val retry = pendingStepUpRetry
                            pendingStepUpRetry = null
                            retry?.invoke()
                        }
                    } catch (e: Exception) {
                        stepUpError = e.message ?: "Step-up verification failed."
                    } finally {
                        stepUpBusy = false
                    }
                }
            },
        )
    }

    if (showUpsertConfigDialog) {
        UpsertConfigDialog(
            defaultEnv = configEnv,
            existing = editingConfigEntry,
            onDismiss = { showUpsertConfigDialog = false },
            onSave = { req ->
                showUpsertConfigDialog = false
                runWithHandling {
                    repository.upsertConfig(idToken, stepUpToken, req)
                    setNotice("Saved ${req.key} (${req.environment}).")
                    configData = repository.listConfig(idToken, configEnv, stepUpToken)
                }
            },
        )
    }

    rollbackEntry?.let { entry ->
        var targetVer by remember(entry) { mutableStateOf((entry.version - 1).coerceAtLeast(1).toString()) }
        val focusManager = LocalFocusManager.current
        SarthiModalSheet(
            onDismiss = { rollbackEntry = null },
            title = "Rollback ${entry.effectiveKey}",
            subtitle = "Current version: v${entry.version}. Enter target version to restore.",
            containerColor = DevPalette.SurfaceElevated,
            titleColor = DevPalette.Ink,
            subtitleColor = DevPalette.InkMuted,
            handleColor = DevPalette.Border,
        ) {
            OutlinedTextField(
                value = targetVer,
                onValueChange = { targetVer = it.filter(Char::isDigit) },
                label = { Text("Target Version") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                singleLine = true,
                colors = devTextFieldColors(),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(modifier = Modifier.height(4.dp))
            Button(
                onClick = {
                    val ver = targetVer.toIntOrNull()
                    if (ver == null || ver < 1) {
                        setNotice("Enter a valid target version >= 1.", isError = true)
                        return@Button
                    }
                    rollbackEntry = null
                    runWithHandling {
                        repository.patchConfig(
                            idToken,
                            stepUpToken,
                            DevConfigPatchRequest(
                                key = entry.effectiveKey,
                                environment = entry.environment,
                                action = "rollback",
                                targetVersion = ver,
                            ),
                        )
                        setNotice("Rolled back ${entry.effectiveKey} to v$ver.")
                        configData = repository.listConfig(idToken, configEnv, stepUpToken)
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = DevPalette.Accent, contentColor = DevPalette.OnAccent),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text("Rollback", fontWeight = FontWeight.SemiBold) }
            TextButton(
                onClick = { rollbackEntry = null },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text("Cancel", color = DevPalette.InkMuted) }
        }
    }

    deleteEntry?.let { entry ->
        SarthiConfirmBottomSheet(
            title = "Delete Config Key?",
            message = "Remove ${entry.effectiveKey} from ${entry.environment} encrypted store?",
            confirmLabel = "Delete Key",
            isDestructive = true,
            containerColor = DevPalette.SurfaceElevated,
            titleColor = DevPalette.ProdFg,
            bodyColor = DevPalette.InkMuted,
            confirmColor = DevPalette.ProdBorder,
            confirmContentColor = Color.White,
            onConfirm = {
                deleteEntry = null
                runWithHandling {
                    repository.deleteConfig(idToken, stepUpToken, entry.effectiveKey, entry.environment)
                    setNotice("Deleted ${entry.effectiveKey}.")
                    configData = repository.listConfig(idToken, configEnv, stepUpToken)
                }
            },
            onDismiss = { deleteEntry = null },
        )
    }

    if (showTestErrorDialog) {
        var msg by remember { mutableStateOf("Control plane diagnostic test error") }
        val focusManager = LocalFocusManager.current
        SarthiModalSheet(
            onDismiss = { showTestErrorDialog = false },
            title = "Emit Test Error",
            containerColor = DevPalette.SurfaceElevated,
            titleColor = DevPalette.Ink,
            subtitleColor = DevPalette.InkMuted,
            handleColor = DevPalette.Border,
        ) {
            OutlinedTextField(
                value = msg,
                onValueChange = { msg = it },
                label = { Text("Error message") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                colors = devTextFieldColors(),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(modifier = Modifier.height(4.dp))
            Button(
                onClick = {
                    showTestErrorDialog = false
                    runWithHandling {
                        repository.sendTestError(idToken, stepUpToken, msg.trim().ifBlank { "Diagnostic test error" })
                        setNotice("Test error recorded.")
                        val resp = repository.getErrors(
                            bearerToken = idToken,
                            status = errorStatusFilter,
                            severity = errorSeverityFilter,
                            env = errorEnvFilter,
                            limit = DEFAULT_PAGE_SIZE,
                            offset = 0,
                        )
                        errorOffset = 0
                        errorsList = resp.errors
                        errorPageInfo = resp.page ?: errorPageInfo
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = DevPalette.WarnBorder, contentColor = Color.Black),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text("Send Test Error", fontWeight = FontWeight.SemiBold) }
            TextButton(
                onClick = { showTestErrorDialog = false },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text("Cancel", color = DevPalette.InkMuted) }
        }
    }

    pickerTarget?.let { target ->
        var reason by remember(target) { mutableStateOf("") }
        val focusManager = LocalFocusManager.current
        SarthiModalSheet(
            onDismiss = { pickerTarget = null },
            title = "Start Impersonation",
            subtitle = "${target.label} (${target.targetUserType}) · ${target.subtitle}",
            containerColor = DevPalette.SurfaceElevated,
            titleColor = DevPalette.WarnFg,
            subtitleColor = DevPalette.InkMuted,
            handleColor = DevPalette.Border,
        ) {
            OutlinedTextField(
                value = reason,
                onValueChange = { reason = it },
                label = { Text("Audit Reason (min 5 chars)") },
                placeholder = { Text("e.g. Support ticket #142 login check") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                colors = devTextFieldColors(),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(modifier = Modifier.height(4.dp))
            Button(
                enabled = reason.trim().length >= 5,
                onClick = {
                    val trimmedReason = reason.trim()
                    pickerTarget = null
                    runWithHandling {
                        impersonationState = repository.impersonateAction(
                            idToken,
                            stepUpToken,
                            ImpersonationActionRequest(
                                action = "start",
                                targetUserId = target.targetUserId,
                                targetUserType = target.targetUserType,
                                schoolId = target.schoolId,
                                reason = trimmedReason,
                            ),
                        )
                        setNotice("Impersonation started for ${target.label}.")
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = DevPalette.WarnBorder, contentColor = Color.Black),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text("Start Session", fontWeight = FontWeight.SemiBold) }
            TextButton(
                onClick = { pickerTarget = null },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) { Text("Cancel", color = DevPalette.InkMuted) }
        }
    }

    if (showSignOutDialog && onSignOut != null) {
        SarthiConfirmBottomSheet(
            title = "Sign Out?",
            message = "You will be signed out of the Developer Control Plane and your ephemeral step-up session will be cleared.",
            confirmLabel = "Sign Out",
            isDestructive = true,
            containerColor = DevPalette.SurfaceElevated,
            titleColor = DevPalette.Ink,
            bodyColor = DevPalette.InkMuted,
            confirmColor = DevPalette.ProdBorder,
            confirmContentColor = Color.White,
            onConfirm = {
                showSignOutDialog = false
                stepUpToken = null
                stepUpExpiresAt = null
                onSignOut()
            },
            onDismiss = { showSignOutDialog = false },
        )
    }
}

@Composable
private fun HealthTabContent(health: DevHealthResponse?, isLoading: Boolean) {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        if (health == null) {
            item {
                if (isLoading) {
                    ErpListSkeleton(rowCount = 4, darkSurface = true)
                } else {
                    DevEmptyState("No health telemetry loaded yet. Tap refresh above to check live status.")
                }
            }
            return@LazyColumn
        }
        item {
            DevCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Overall Status", style = MaterialTheme.typography.labelMedium, color = DevPalette.InkMuted)
                        Text(
                            text = health.overall.uppercase(),
                            style = MaterialTheme.typography.titleLarge,
                            color = statusColor(health.overall).second,
                            fontFamily = JetBrainsMonoFont,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                    DevStatusBadge(health.overall)
                }
                Spacer(modifier = Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    DevMiniMetric("Critical", health.unresolvedCriticalErrors.toString(), health.unresolvedCriticalErrors > 0, Modifier.weight(1f))
                    DevMiniMetric("Open Errors", health.unresolvedTotalErrors.toString(), health.unresolvedTotalErrors > 0, Modifier.weight(1f))
                    DevMiniMetric("MFA", if (health.mfaConfigured) "ON" else "OFF", false, Modifier.weight(1f))
                }
                if (health.checkedAt.isNotBlank()) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        "Checked: ${health.checkedAt}",
                        style = MaterialTheme.typography.labelSmall,
                        color = DevPalette.InkMuted,
                    )
                }
            }
        }
        if (health.services.isEmpty()) {
            item { DevEmptyState("No service probes returned.") }
        } else {
            items(health.services, key = { it.id.ifBlank { it.label } }) { svc ->
                DevCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(svc.label.ifBlank { svc.id }, color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                            Text(svc.id, style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            svc.latencyMs?.let {
                                Text("${it}ms", style = MaterialTheme.typography.labelSmall, color = DevPalette.Accent)
                            }
                            DevStatusBadge(svc.status)
                        }
                    }
                    if (svc.detail.isNotBlank()) {
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(svc.detail, style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
                    }
                }
            }
        }
    }
}

@Composable
private fun ConfigTabContent(
    selectedEnv: String,
    onSelectEnv: (String) -> Unit,
    data: DevConfigListResponse?,
    testingIntegration: String?,
    testResults: Map<String, DevConfigTestResponse>,
    onAddKey: () -> Unit,
    onEditKey: (DevConfigEntry) -> Unit,
    onToggleKey: (DevConfigEntry, Boolean) -> Unit,
    onRollbackKey: (DevConfigEntry) -> Unit,
    onDeleteKey: (DevConfigEntry) -> Unit,
    onTestIntegration: (String) -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("uat", "production", "shared").forEach { env ->
                        FilterChip(
                            selected = selectedEnv == env,
                            onClick = { onSelectEnv(env) },
                            label = { Text(env.uppercase(), fontFamily = JetBrainsMonoFont, fontSize = 11.sp) },
                            colors = devChipColors(env == "production"),
                        )
                    }
                }
                Button(
                    onClick = onAddKey,
                    colors = ButtonDefaults.buttonColors(containerColor = DevPalette.Accent, contentColor = DevPalette.OnAccent),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text("Set Key")
                }
            }
        }

        data?.let { cfg ->
            item {
                DevCard(
                    borderColor = if (cfg.masterKeyPersistent) DevPalette.Border else DevPalette.WarnBorder,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(
                            imageVector = if (cfg.masterKeyPersistent) Icons.Outlined.CheckCircle else Icons.Outlined.WarningAmber,
                            contentDescription = null,
                            tint = if (cfg.masterKeyPersistent) DevPalette.HealthyFg else DevPalette.WarnFg,
                            modifier = Modifier.size(18.dp),
                        )
                        Column {
                            Text(
                                text = "Master Key Source: ${cfg.masterKeySource}",
                                style = MaterialTheme.typography.labelMedium,
                                color = DevPalette.Ink,
                                fontFamily = JetBrainsMonoFont,
                            )
                            Text(
                                text = if (cfg.masterKeyPersistent) "Encrypted store persistence verified." else "Non-persistent key warning: encrypted overrides may not survive restarts.",
                                style = MaterialTheme.typography.bodySmall,
                                color = DevPalette.InkMuted,
                            )
                        }
                    }
                }
            }
        }

        item {
            DevCard {
                Text("Integration Probes", style = MaterialTheme.typography.labelMedium, color = DevPalette.Ink)
                Spacer(modifier = Modifier.height(6.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(KNOWN_INTEGRATIONS, key = { it }) { name ->
                        val busy = testingIntegration == name
                        OutlinedButton(
                            enabled = !busy,
                            onClick = { onTestIntegration(name) },
                            border = BorderStroke(1.dp, DevPalette.Border),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        ) {
                            if (busy) {
                                CircularProgressIndicator(modifier = Modifier.size(12.dp), strokeWidth = 2.dp, color = DevPalette.Accent)
                                Spacer(modifier = Modifier.width(6.dp))
                            }
                            Text(name, fontFamily = JetBrainsMonoFont, color = DevPalette.Ink, fontSize = 11.sp)
                        }
                    }
                }
                testResults.forEach { (name, res) ->
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("$name: ${res.message.ifBlank { res.status }}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted, modifier = Modifier.weight(1f))
                        Spacer(modifier = Modifier.width(8.dp))
                        DevStatusBadge(if (res.ok) res.status else "unavailable")
                    }
                }
            }
        }

        val entries = data?.entries.orEmpty()
        if (entries.isEmpty()) {
            item { DevEmptyState("No configuration keys found for $selectedEnv.") }
        } else {
            items(entries, key = { "${it.environment}:${it.effectiveKey}" }) { entry ->
                DevCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(entry.effectiveKey, color = DevPalette.Ink, fontFamily = JetBrainsMonoFont, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                            Text(
                                "${entry.category.ifBlank { "general" }} · ${entry.source} · v${entry.version}" + if (entry.requiresRestart) " · restart" else "",
                                style = MaterialTheme.typography.labelSmall,
                                color = DevPalette.InkMuted,
                            )
                        }
                        Switch(
                            checked = entry.isEnabled,
                            onCheckedChange = { onToggleKey(entry, it) },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = DevPalette.Accent,
                            ),
                        )
                    }
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = entry.maskedPreview.ifBlank { if (entry.isUnset) "<unset>" else "••••••••" },
                        style = MaterialTheme.typography.labelSmall,
                        color = DevPalette.Accent,
                    )
                    if (entry.description.isNotBlank()) {
                        Text(entry.description, style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
                    }
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick = { onEditKey(entry) }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                            Text("Rotate / Edit", color = DevPalette.Accent, fontSize = 12.sp)
                        }
                        if (entry.version > 1) {
                            TextButton(onClick = { onRollbackKey(entry) }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                                Icon(Icons.Outlined.Restore, contentDescription = null, modifier = Modifier.size(14.dp), tint = DevPalette.WarnFg)
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Rollback", color = DevPalette.WarnFg, fontSize = 12.sp)
                            }
                        }
                        if (entry.isStoredInDatabase) {
                            TextButton(onClick = { onDeleteKey(entry) }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                                Icon(Icons.Outlined.Delete, contentDescription = null, modifier = Modifier.size(14.dp), tint = DevPalette.ProdFg)
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Delete", color = DevPalette.ProdFg, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DatabaseTabContent(
    subTab: DbSubTab,
    onSelectSubTab: (DbSubTab) -> Unit,
    dbHealth: JsonObject?,
    tables: List<DevTableInfo>,
    orphans: List<DevOrphanCheck>,
    orphansTotal: Long?,
    orphansCheckedAt: String,
    migrations: List<DevMigrationInfo>,
    schemaTable: String,
    onSelectSchemaTable: (String) -> Unit,
    schemaRaw: String,
    sql: String,
    onSqlChange: (String) -> Unit,
    limit: Int,
    onLimitChange: (Int) -> Unit,
    queryResult: DevDatabaseQueryResponse?,
    onRunQuery: () -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        item {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items(DbSubTab.entries, key = { it.name }) { item ->
                    FilterChip(
                        selected = subTab == item,
                        onClick = { onSelectSubTab(item) },
                        label = { Text(item.label, fontSize = 12.sp) },
                        colors = devChipColors(false),
                    )
                }
            }
        }
        when (subTab) {
            DbSubTab.TABLES -> {
                dbHealth?.let { obj ->
                    item {
                        DevCard {
                            Text("Database Health", style = MaterialTheme.typography.labelMedium, color = DevPalette.Accent)
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = obj.toString(),
                                style = MaterialTheme.typography.labelSmall,
                                color = DevPalette.InkMuted,
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                            )
                        }
                    }
                }
                if (tables.isEmpty()) {
                    item { DevEmptyState("No table statistics returned.") }
                } else {
                    items(tables, key = { it.tableName }) { t ->
                        DevCard {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text(t.tableName, color = DevPalette.Ink, fontFamily = JetBrainsMonoFont, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                DevStatusBadge(if (t.rlsEnabled) "RLS ON" else "RLS OFF", forceWarning = !t.rlsEnabled)
                            }
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                "Rows: ~${t.estimatedRows} · Size: ${formatBytes(t.totalBytes)} · Columns: ${t.columnCount}",
                                style = MaterialTheme.typography.labelSmall,
                                color = DevPalette.InkMuted,
                            )
                        }
                    }
                }
            }
            DbSubTab.ORPHANS -> {
                orphansTotal?.let { total ->
                    item {
                        DevCard(borderColor = if (total > 0) DevPalette.ProdBorder else DevPalette.HealthyFg) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text("Total Orphans", color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                                Text(
                                    total.toString(),
                                    fontFamily = JetBrainsMonoFont,
                                    color = if (total > 0) DevPalette.ProdFg else DevPalette.HealthyFg,
                                    fontWeight = FontWeight.Bold,
                                )
                            }
                            if (orphansCheckedAt.isNotBlank()) {
                                Text("Checked: $orphansCheckedAt", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                            }
                        }
                    }
                }
                if (orphans.isEmpty()) {
                    item { DevEmptyState("No orphan checks returned.") }
                } else {
                    items(orphans, key = { it.effectiveLabel.ifBlank { "${it.sourceTable}:${it.targetTable}" } }) { check ->
                        val count = check.effectiveCount
                        DevCard(borderColor = if (count > 0) DevPalette.ProdBorder else DevPalette.Border) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text(check.effectiveLabel, color = DevPalette.Ink, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    if (check.status.isNotBlank()) {
                                        DevStatusBadge(check.status, forceError = count > 0)
                                    }
                                    Text(
                                        text = count.toString(),
                                        fontFamily = JetBrainsMonoFont,
                                        color = if (count > 0) DevPalette.ProdFg else DevPalette.HealthyFg,
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                            }
                            val detail = check.effectiveDetail
                            if (detail.isNotBlank()) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(detail, style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
                            }
                        }
                    }
                }
            }
            DbSubTab.MIGRATIONS -> {
                if (migrations.isEmpty()) {
                    item { DevEmptyState("No migrations recorded.") }
                } else {
                    items(migrations, key = { "${it.version}_${it.name}" }) { m ->
                        DevCard {
                            Text(m.version, fontFamily = JetBrainsMonoFont, color = DevPalette.Accent, fontWeight = FontWeight.SemiBold)
                            Text(m.name, color = DevPalette.Ink, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
            DbSubTab.QUERY -> {
                item {
                    DevCard {
                        Text("Read-Only SQL Runner", style = MaterialTheme.typography.labelMedium, color = DevPalette.Ink)
                        Spacer(modifier = Modifier.height(6.dp))
                        OutlinedTextField(
                            value = sql,
                            onValueChange = onSqlChange,
                            placeholder = { Text("SELECT id, role FROM user_profiles LIMIT 10") },
                            minLines = 3,
                            maxLines = 6,
                            colors = devTextFieldColors(),
                            textStyle = MaterialTheme.typography.bodySmall.copy(fontFamily = JetBrainsMonoFont, color = DevPalette.Ink),
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf(25, 50, 100).forEach { l ->
                                    FilterChip(
                                        selected = limit == l,
                                        onClick = { onLimitChange(l) },
                                        label = { Text("LIMIT $l", fontFamily = JetBrainsMonoFont, fontSize = 10.sp) },
                                        colors = devChipColors(false),
                                    )
                                }
                            }
                            Button(
                                onClick = onRunQuery,
                                colors = ButtonDefaults.buttonColors(containerColor = DevPalette.Accent, contentColor = DevPalette.OnAccent),
                            ) {
                                Icon(Icons.Outlined.PlayArrow, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Run")
                            }
                        }
                    }
                }
                queryResult?.let { qr ->
                    item {
                        DevCard {
                            Text(
                                text = "Rows: ${qr.rowCount} · ${qr.durationMs}ms" + if (qr.truncated) " (truncated)" else "",
                                style = MaterialTheme.typography.labelSmall,
                                color = DevPalette.HealthyFg,
                            )
                            if (!qr.error.isNullOrBlank()) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(qr.error, style = MaterialTheme.typography.bodySmall, color = DevPalette.ProdFg)
                            }
                        }
                    }
                    itemsIndexed(qr.rows, key = { index, row -> "row:$index:${row.hashCode()}" }) { _, row ->
                        DevCard {
                            Text(
                                text = row.toString(),
                                style = MaterialTheme.typography.labelSmall,
                                color = DevPalette.Ink,
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                            )
                        }
                    }
                }
            }
            DbSubTab.SCHEMA -> {
                if (tables.isNotEmpty()) {
                    item {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            items(tables, key = { "sch:${it.tableName}" }) { t ->
                                FilterChip(
                                    selected = schemaTable == t.tableName,
                                    onClick = { onSelectSchemaTable(t.tableName) },
                                    label = { Text(t.tableName, fontFamily = JetBrainsMonoFont, fontSize = 10.sp) },
                                    colors = devChipColors(false),
                                )
                            }
                        }
                    }
                }
                item {
                    if (schemaRaw.isBlank()) {
                        DevEmptyState("Select a table to inspect its schema.")
                    } else {
                        DevCard {
                            if (schemaTable.isNotBlank()) {
                                Text("Table: $schemaTable", style = MaterialTheme.typography.labelMedium, color = DevPalette.Accent, fontFamily = JetBrainsMonoFont)
                                Spacer(modifier = Modifier.height(6.dp))
                            }
                            Text(
                                text = schemaRaw,
                                style = MaterialTheme.typography.labelSmall,
                                color = DevPalette.Ink,
                                modifier = Modifier.horizontalScroll(rememberScrollState()),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EnvsTabContent(envs: DevEnvironmentsResponse?, isLoading: Boolean) {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        if (envs == null) {
            item {
                if (isLoading) {
                    ErpListSkeleton(rowCount = 3, darkSurface = true)
                } else {
                    DevEmptyState("No environment metadata loaded yet. Tap refresh above to retry.")
                }
            }
            return@LazyColumn
        }
        item {
            DevCard {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Runtime", style = MaterialTheme.typography.titleSmall, color = DevPalette.Ink)
                    DevEnvPill(envs.currentEnvironment)
                }
                Spacer(modifier = Modifier.height(8.dp))
                Text("App: v${envs.appVersion}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                Text("Node: ${envs.nodeVersion.ifBlank { "—" }} · Next.js: ${envs.nextVersion.ifBlank { "—" }}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                Text("Vercel API: ${if (envs.vercelConfigured) "Connected" else "Not configured"}", style = MaterialTheme.typography.labelSmall, color = if (envs.vercelConfigured) DevPalette.HealthyFg else DevPalette.WarnFg)
            }
        }
        if (envs.deployments.isEmpty()) {
            item { DevEmptyState("No deployments reported.") }
        } else {
            items(envs.deployments, key = { it.id.ifBlank { it.url } }) { d ->
                DevCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(d.commitMessage.ifBlank { d.id }, color = DevPalette.Ink, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Spacer(modifier = Modifier.width(8.dp))
                        DevStatusBadge(d.state)
                    }
                    Spacer(modifier = Modifier.height(4.dp))
                    Text("${d.target.uppercase()} · ${d.createdAt}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                    if (d.url.isNotBlank()) {
                        Text(d.url, style = MaterialTheme.typography.labelSmall, color = DevPalette.Accent)
                    }
                }
            }
        }
    }
}

@Composable
private fun ErrorsTabContent(
    statusFilter: String,
    onStatusFilter: (String) -> Unit,
    severityFilter: String,
    onSeverityFilter: (String) -> Unit,
    envFilter: String,
    onEnvFilter: (String) -> Unit,
    errors: List<DevErrorEntry>,
    pageInfo: DevPageInfo?,
    currentOffset: Int,
    pageSize: Int,
    onPreviousPage: () -> Unit,
    onNextPage: () -> Unit,
    onUpdateStatus: (DevErrorEntry, String) -> Unit,
    onOpenTestError: () -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(listOf("open", "resolved", "ignored", ""), key = { "st:$it" }) { st ->
                        FilterChip(
                            selected = statusFilter == st,
                            onClick = { onStatusFilter(st) },
                            label = { Text(st.ifBlank { "all" }.uppercase(), fontSize = 10.sp) },
                            colors = devChipColors(false),
                        )
                    }
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(listOf("", "uat", "production", "shared"), key = { "env:$it" }) { e ->
                        FilterChip(
                            selected = envFilter == e,
                            onClick = { onEnvFilter(e) },
                            label = { Text(e.ifBlank { "all envs" }.uppercase(), fontSize = 10.sp) },
                            colors = devChipColors(e == "production"),
                        )
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                        items(listOf("", "critical", "error", "warning"), key = { "sev:$it" }) { sev ->
                            FilterChip(
                                selected = severityFilter == sev,
                                onClick = { onSeverityFilter(sev) },
                                label = { Text(sev.ifBlank { "all sev" }.uppercase(), fontSize = 10.sp) },
                                colors = devChipColors(sev == "critical"),
                            )
                        }
                    }
                    OutlinedButton(
                        onClick = onOpenTestError,
                        border = BorderStroke(1.dp, DevPalette.WarnBorder),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                    ) {
                        Text("Test", color = DevPalette.WarnFg, fontSize = 11.sp)
                    }
                }
            }
        }
        if (errors.isEmpty()) {
            item { DevEmptyState("No errors match the current filters.") }
        } else {
            items(errors, key = { it.id }) { err ->
                var expanded by remember(err.id) { mutableStateOf(false) }
                DevCard(borderColor = if (err.severity == "critical") DevPalette.ProdBorder else DevPalette.Border) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                            DevStatusBadge(err.severity, forceError = err.severity == "critical")
                            Text("×${err.occurrences}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                        }
                        DevEnvPill(err.environment.ifBlank { "uat" })
                    }
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(err.errorType.ifBlank { "Error" }, fontFamily = JetBrainsMonoFont, color = DevPalette.Ink, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                    Text(err.message, style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
                    if (err.route.isNotBlank() || err.component.isNotBlank()) {
                        Text("${err.component} ${err.route}".trim(), style = MaterialTheme.typography.labelSmall, color = DevPalette.Accent)
                    }
                    if (err.correlationId.isNotBlank()) {
                        Text("cid: ${err.correlationId}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                    }
                    if (err.stackTrace.isNotBlank()) {
                        TextButton(onClick = { expanded = !expanded }, contentPadding = PaddingValues(0.dp)) {
                            Icon(if (expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, contentDescription = null, modifier = Modifier.size(16.dp), tint = DevPalette.Accent)
                            Text(if (expanded) "Hide Stack Trace" else "Show Stack Trace", color = DevPalette.Accent, fontSize = 11.sp)
                        }
                        if (expanded) {
                            Surface(color = DevPalette.Canvas, shape = RoundedCornerShape(8.dp)) {
                                Text(
                                    text = err.stackTrace,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = DevPalette.NeutralFg,
                                    modifier = Modifier.padding(8.dp).horizontalScroll(rememberScrollState()),
                                )
                            }
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (err.status != "resolved") {
                            TextButton(onClick = { onUpdateStatus(err, "resolved") }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                                Text("Resolve", color = DevPalette.HealthyFg, fontSize = 12.sp)
                            }
                        }
                        if (err.status != "ignored") {
                            TextButton(onClick = { onUpdateStatus(err, "ignored") }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                                Text("Ignore", color = DevPalette.WarnFg, fontSize = 12.sp)
                            }
                        }
                        if (err.status != "open") {
                            TextButton(onClick = { onUpdateStatus(err, "open") }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                                Text("Reopen", color = DevPalette.Accent, fontSize = 12.sp)
                            }
                        }
                    }
                }
            }
        }
        if (errors.isNotEmpty() || currentOffset > 0) {
            item(key = "errors_pagination") {
                DevPaginationBar(
                    offset = pageInfo?.offset ?: currentOffset,
                    limit = pageInfo?.limit ?: pageSize,
                    itemCount = errors.size,
                    hasMore = pageInfo?.hasMore == true,
                    onPrevious = onPreviousPage,
                    onNext = onNextPage,
                )
            }
        }
    }
}

@Composable
private fun ImpersonateTabContent(
    state: ImpersonationStateResponse?,
    query: String,
    onQueryChange: (String) -> Unit,
    onSearch: () -> Unit,
    picker: SuperAdminUsersResponse?,
    pageInfo: DevPageInfo?,
    currentOffset: Int,
    pageSize: Int,
    onPreviousPage: () -> Unit,
    onNextPage: () -> Unit,
    onSelectTarget: (ImpersonateTargetSelection) -> Unit,
    onExitActive: () -> Unit,
    onRevokeSession: (String) -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        state?.activeSession?.let { active ->
            item {
                DevCard(borderColor = DevPalette.WarnBorder) {
                    Text("ACTIVE IMPERSONATION", style = MaterialTheme.typography.labelSmall, color = DevPalette.WarnFg, fontWeight = FontWeight.Bold)
                    Spacer(modifier = Modifier.height(4.dp))
                    Text("${active.targetUserName} (${active.targetUserRole})", color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                    Text("School: ${active.schoolId} · Reason: ${active.reason}", style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
                    Text("Expires: ${active.expiresAt}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                    Spacer(modifier = Modifier.height(8.dp))
                    Button(
                        onClick = onExitActive,
                        colors = ButtonDefaults.buttonColors(containerColor = DevPalette.ProdBorder, contentColor = Color.White),
                    ) { Text("Exit Session") }
                }
            }
        }

        item {
            DevCard {
                Text("Start Impersonation Session", style = MaterialTheme.typography.labelMedium, color = DevPalette.Ink)
                Spacer(modifier = Modifier.height(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = query,
                        onValueChange = onQueryChange,
                        placeholder = { Text("Search name, email, login ID...") },
                        singleLine = true,
                        colors = devTextFieldColors(),
                        modifier = Modifier.weight(1f),
                    )
                    Button(
                        onClick = onSearch,
                        colors = ButtonDefaults.buttonColors(containerColor = DevPalette.Accent, contentColor = DevPalette.OnAccent),
                    ) {
                        Icon(Icons.Outlined.Search, contentDescription = "Search", modifier = Modifier.size(18.dp))
                    }
                }
            }
        }

        val staffUsers = picker?.users.orEmpty().filter { !it.isSuperAdmin }
        val students = picker?.students.orEmpty()
        if (staffUsers.isEmpty() && students.isEmpty()) {
            item { DevEmptyState("Search for a staff user or student to start an audited impersonation session.") }
        }
        items(staffUsers, key = { "u:${it.schoolId}:${it.id}" }) { u ->
            DevCard {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(u.displayName.ifBlank { u.email ?: u.id }, color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                        Text("${u.role} · ${u.schoolId} · ${u.email.orEmpty()}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                    }
                    OutlinedButton(
                        onClick = {
                            onSelectTarget(
                                ImpersonateTargetSelection(
                                    targetUserId = u.id,
                                    targetUserType = "staff",
                                    schoolId = u.schoolId,
                                    label = u.displayName.ifBlank { u.email ?: u.id },
                                    subtitle = "${u.role} · ${u.schoolId}",
                                )
                            )
                        },
                        border = BorderStroke(1.dp, DevPalette.WarnBorder),
                    ) { Text("Assume", color = DevPalette.WarnFg, fontSize = 11.sp) }
                }
            }
        }
        items(students, key = { "s:${it.schoolId}:${it.id}" }) { s ->
            DevCard {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(s.name, color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                        Text("student · ${s.loginId} · ${s.className} ${s.section}".trim(), style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                    }
                    OutlinedButton(
                        onClick = {
                            onSelectTarget(
                                ImpersonateTargetSelection(
                                    targetUserId = s.id,
                                    targetUserType = "student",
                                    schoolId = s.schoolId,
                                    label = s.name,
                                    subtitle = "student · ${s.loginId} · ${s.schoolId}",
                                )
                            )
                        },
                        border = BorderStroke(1.dp, DevPalette.WarnBorder),
                    ) { Text("Assume", color = DevPalette.WarnFg, fontSize = 11.sp) }
                }
            }
        }

        val totalPickerItems = staffUsers.size + students.size
        if (totalPickerItems > 0 || currentOffset > 0) {
            item(key = "picker_pagination") {
                DevPaginationBar(
                    offset = pageInfo?.offset ?: currentOffset,
                    limit = pageInfo?.limit ?: pageSize,
                    itemCount = totalPickerItems,
                    hasMore = pageInfo?.hasMore == true,
                    onPrevious = onPreviousPage,
                    onNext = onNextPage,
                )
            }
        }

        val sessions = state?.sessions.orEmpty()
        if (sessions.isNotEmpty()) {
            item {
                Text("Recent Sessions", style = MaterialTheme.typography.labelMedium, color = DevPalette.InkMuted, modifier = Modifier.padding(top = 6.dp))
            }
            items(sessions, key = { it.id }) { sess ->
                DevCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("${sess.targetUserName} (${sess.targetUserRole})", color = DevPalette.Ink, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                            Text("Reason: ${sess.reason}", style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
                            Text("${sess.startedAt} · ${sess.id}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                        }
                        if (sess.status == "active") {
                            TextButton(onClick = { onRevokeSession(sess.id) }) {
                                Text("Revoke", color = DevPalette.ProdFg, fontSize = 12.sp)
                            }
                        } else {
                            DevStatusBadge(sess.status)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AuditTabContent(
    envFilter: String,
    onEnvFilter: (String) -> Unit,
    outcomeFilter: String,
    onOutcomeFilter: (String) -> Unit,
    logs: List<DevAuditLogEntry>,
    pageInfo: DevPageInfo?,
    currentOffset: Int,
    pageSize: Int,
    onPreviousPage: () -> Unit,
    onNextPage: () -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(listOf("", "success", "failure", "denied"), key = { "out:$it" }) { out ->
                        FilterChip(
                            selected = outcomeFilter == out,
                            onClick = { onOutcomeFilter(out) },
                            label = { Text(out.ifBlank { "all outcomes" }.uppercase(), fontSize = 10.sp) },
                            colors = devChipColors(out == "denied"),
                        )
                    }
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(listOf("", "uat", "production", "shared"), key = { "aenv:$it" }) { env ->
                        FilterChip(
                            selected = envFilter == env,
                            onClick = { onEnvFilter(env) },
                            label = { Text(env.ifBlank { "all envs" }.uppercase(), fontSize = 10.sp) },
                            colors = devChipColors(env == "production"),
                        )
                    }
                }
            }
        }
        if (logs.isEmpty()) {
            item { DevEmptyState("No audit logs found.") }
        } else {
            items(logs, key = { it.id }) { log ->
                DevCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(log.action, fontFamily = JetBrainsMonoFont, color = DevPalette.Ink, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, modifier = Modifier.weight(1f))
                        DevStatusBadge(log.outcome, forceError = log.outcome == "denied" || log.outcome == "failure")
                    }
                    Spacer(modifier = Modifier.height(4.dp))
                    Text("${log.actorEmail} → ${log.targetType}:${log.targetId}", style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
                    Text("${log.environment.uppercase()} · ${log.createdAt} · cid:${log.correlationId}", style = MaterialTheme.typography.labelSmall, color = DevPalette.Accent)
                }
            }
        }
        if (logs.isNotEmpty() || currentOffset > 0) {
            item(key = "audit_pagination") {
                DevPaginationBar(
                    offset = pageInfo?.offset ?: currentOffset,
                    limit = pageInfo?.limit ?: pageSize,
                    itemCount = logs.size,
                    hasMore = pageInfo?.hasMore == true,
                    onPrevious = onPreviousPage,
                    onNext = onNextPage,
                )
            }
        }
    }
}

@Composable
private fun DevPaginationBar(
    offset: Int,
    limit: Int,
    itemCount: Int,
    hasMore: Boolean,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
) {
    val canPrev = offset > 0
    val rangeText = if (itemCount == 0) {
        "0 items"
    } else {
        val start = offset + 1
        val end = offset + itemCount
        "$start–$end"
    }
    Surface(
        color = DevPalette.Surface,
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, DevPalette.Border),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            OutlinedButton(
                enabled = canPrev,
                onClick = onPrevious,
                border = BorderStroke(1.dp, if (canPrev) DevPalette.Border else DevPalette.Border.copy(alpha = 0.4f)),
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
            ) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.NavigateBefore,
                    contentDescription = "Previous",
                    modifier = Modifier.size(16.dp),
                    tint = if (canPrev) DevPalette.Ink else DevPalette.InkMuted,
                )
                Spacer(modifier = Modifier.width(2.dp))
                Text(
                    "Previous",
                    fontSize = 11.sp,
                    color = if (canPrev) DevPalette.Ink else DevPalette.InkMuted,
                )
            }
            Text(
                text = "$rangeText · limit $limit",
                style = MaterialTheme.typography.labelSmall,
                color = DevPalette.InkMuted,
                fontFamily = JetBrainsMonoFont,
            )
            OutlinedButton(
                enabled = hasMore,
                onClick = onNext,
                border = BorderStroke(1.dp, if (hasMore) DevPalette.Accent else DevPalette.Border.copy(alpha = 0.4f)),
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
            ) {
                Text(
                    "Next",
                    fontSize = 11.sp,
                    color = if (hasMore) DevPalette.Accent else DevPalette.InkMuted,
                )
                Spacer(modifier = Modifier.width(2.dp))
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.NavigateNext,
                    contentDescription = "Next",
                    modifier = Modifier.size(16.dp),
                    tint = if (hasMore) DevPalette.Accent else DevPalette.InkMuted,
                )
            }
        }
    }
}

@Composable
private fun StepUpDialog(
    mfaConfigured: Boolean,
    busy: Boolean,
    errorText: String?,
    onDismiss: () -> Unit,
    onSubmit: (method: String, code: String?) -> Unit,
) {
    var code by remember { mutableStateOf("") }
    val focusManager = LocalFocusManager.current
    SarthiModalSheet(
        onDismiss = onDismiss,
        title = "Step-Up Verification",
        subtitle = if (mfaConfigured) {
            "Enter your 6-digit TOTP authenticator code to unlock privileged developer operations."
        } else {
            "Confirm your recent Google sign-in to unlock privileged developer operations."
        },
        containerColor = DevPalette.SurfaceElevated,
        titleColor = DevPalette.WarnFg,
        subtitleColor = DevPalette.InkMuted,
        handleColor = DevPalette.Border,
    ) {
        if (mfaConfigured) {
            OutlinedTextField(
                value = code,
                onValueChange = { if (it.length <= 6) code = it.filter(Char::isDigit) },
                label = { Text("6-digit TOTP Code") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = {
                    focusManager.clearFocus()
                    if (!busy && code.length == 6) onSubmit("totp", code)
                }),
                colors = devTextFieldColors(),
                textStyle = MaterialTheme.typography.titleMedium.copy(fontFamily = JetBrainsMonoFont, color = DevPalette.Ink),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (!errorText.isNullOrBlank()) {
            Text(errorText, style = MaterialTheme.typography.bodySmall, color = DevPalette.ProdFg)
        }
        Spacer(modifier = Modifier.height(4.dp))
        Button(
            enabled = !busy && (!mfaConfigured || code.length == 6),
            onClick = {
                if (mfaConfigured) onSubmit("totp", code) else onSubmit("recent_auth", null)
            },
            colors = ButtonDefaults.buttonColors(containerColor = DevPalette.Accent, contentColor = DevPalette.OnAccent),
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) {
            if (busy) {
                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = DevPalette.OnAccent)
            } else {
                Text(if (mfaConfigured) "Verify TOTP" else "Confirm Recent Sign-In", fontWeight = FontWeight.SemiBold)
            }
        }
        TextButton(
            enabled = !busy,
            onClick = onDismiss,
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) { Text("Cancel", color = DevPalette.InkMuted) }
    }
}

@Composable
private fun UpsertConfigDialog(
    defaultEnv: String,
    existing: DevConfigEntry?,
    onDismiss: () -> Unit,
    onSave: (DevConfigUpsertRequest) -> Unit,
) {
    var key by remember(existing) { mutableStateOf(existing?.effectiveKey.orEmpty()) }
    var env by remember(existing, defaultEnv) { mutableStateOf(existing?.environment ?: defaultEnv) }
    var value by remember(existing) { mutableStateOf("") }
    var category by remember(existing) { mutableStateOf(existing?.category?.ifBlank { "integration" } ?: "integration") }
    var description by remember(existing) { mutableStateOf(existing?.description.orEmpty()) }
    var isSecret by remember(existing) { mutableStateOf(existing?.isSecret ?: true) }
    var requiresRestart by remember(existing) { mutableStateOf(existing?.requiresRestart ?: false) }
    val focusManager = LocalFocusManager.current

    SarthiModalSheet(
        onDismiss = onDismiss,
        title = if (existing == null) "Add Config Key" else "Rotate ${existing.effectiveKey}",
        subtitle = "Swipe down to close",
        containerColor = DevPalette.SurfaceElevated,
        titleColor = DevPalette.Ink,
        subtitleColor = DevPalette.InkMuted,
        handleColor = DevPalette.Border,
    ) {
        OutlinedTextField(
            value = key,
            onValueChange = { key = it.trim().uppercase() },
            enabled = existing == null,
            label = { Text("KEY_NAME") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
            colors = devTextFieldColors(),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("uat", "production", "shared").forEach { e ->
                FilterChip(
                    selected = env == e,
                    onClick = { if (existing == null) env = e },
                    label = { Text(e.uppercase(), fontSize = 10.sp) },
                    colors = devChipColors(e == "production"),
                )
            }
        }
        OutlinedTextField(
            value = value,
            onValueChange = { value = it },
            label = { Text("Value") },
            singleLine = true,
            visualTransformation = if (isSecret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
            colors = devTextFieldColors(),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = category,
            onValueChange = { category = it },
            label = { Text("Category") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
            colors = devTextFieldColors(),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = description,
            onValueChange = { description = it },
            label = { Text("Description") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
            colors = devTextFieldColors(),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(modifier = Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = isSecret,
                    onCheckedChange = { isSecret = it },
                    colors = CheckboxDefaults.colors(checkedColor = DevPalette.Accent),
                )
                Text("Secret (masked)", color = DevPalette.Ink, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Row(modifier = Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = requiresRestart,
                    onCheckedChange = { requiresRestart = it },
                    colors = CheckboxDefaults.colors(checkedColor = DevPalette.Accent),
                )
                Text("Restart", color = DevPalette.Ink, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        Spacer(modifier = Modifier.height(4.dp))
        Button(
            enabled = key.isNotBlank() && value.isNotEmpty(),
            onClick = {
                onSave(
                    DevConfigUpsertRequest(
                        key = key,
                        environment = env,
                        value = value,
                        category = category.ifBlank { "integration" },
                        isSecret = isSecret,
                        description = description.trim(),
                        requiresRestart = requiresRestart,
                    )
                )
            },
            colors = ButtonDefaults.buttonColors(containerColor = DevPalette.Accent, contentColor = DevPalette.OnAccent),
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) { Text("Save", fontWeight = FontWeight.SemiBold) }
        TextButton(
            onClick = onDismiss,
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) { Text("Cancel", color = DevPalette.InkMuted) }
    }
}

@Composable
private fun DevEnvPill(env: String) {
    val norm = env.trim().lowercase()
    val (bg, fg, border) = when (norm) {
        "production", "prod" -> Triple(DevPalette.ProdBg, DevPalette.ProdFg, DevPalette.ProdBorder)
        "uat" -> Triple(DevPalette.WarnBg, DevPalette.WarnFg, DevPalette.WarnBorder)
        else -> Triple(DevPalette.UatBlueBg, DevPalette.UatBlueFg, DevPalette.Accent)
    }
    Surface(
        color = bg,
        shape = RoundedCornerShape(6.dp),
        border = BorderStroke(1.dp, border),
    ) {
        Text(
            text = norm.uppercase(),
            style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold, letterSpacing = 0.6.sp),
            color = fg,
            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
        )
    }
}

@Composable
private fun DevStatusBadge(status: String, forceWarning: Boolean = false, forceError: Boolean = false) {
    val (bg, fg) = when {
        forceError -> DevPalette.ProdBg to DevPalette.ProdFg
        forceWarning -> DevPalette.WarnBg to DevPalette.WarnFg
        else -> statusColor(status)
    }
    Surface(color = bg, shape = RoundedCornerShape(999.dp)) {
        Text(
            text = status.uppercase(),
            style = MaterialTheme.typography.labelSmall,
            color = fg,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
        )
    }
}

private fun statusColor(status: String): Pair<Color, Color> = when (status.trim().lowercase()) {
    "healthy", "ready", "success", "resolved", "ok" -> DevPalette.HealthyBg to DevPalette.HealthyFg
    "degraded", "warning", "building", "queued", "ignored", "active" -> DevPalette.WarnBg to DevPalette.WarnFg
    "unavailable", "critical", "error", "failure", "denied", "missing", "unset", "revoked" -> DevPalette.ProdBg to DevPalette.ProdFg
    else -> DevPalette.NeutralBg to DevPalette.NeutralFg
}

@Composable
private fun DevMiniMetric(label: String, value: String, alert: Boolean, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier,
        color = DevPalette.Canvas,
        shape = RoundedCornerShape(8.dp),
        border = BorderStroke(1.dp, if (alert) DevPalette.ProdBorder else DevPalette.Border),
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = DevPalette.InkMuted)
            Text(
                value,
                style = MaterialTheme.typography.titleMedium,
                fontFamily = JetBrainsMonoFont,
                color = if (alert) DevPalette.ProdFg else DevPalette.Ink,
                fontWeight = FontWeight.Bold,
            )
        }
    }
}


@Composable
private fun PerformanceTabContent(
    refreshTick: Int,
    health: DevHealthResponse?,
    healthPingMs: Long?,
    healthPingError: String?,
    dbPingMs: Long?,
    dbPingError: String?,
    apiBaseUrl: String,
    buildEnvironment: String,
    isLoading: Boolean,
    onPing: () -> Unit,
    onClearAttempts: () -> Unit,
) {
    // Genuine measured data only: device-side HTTP attempt timings recorded
    // by ApiClient, live health/database ping round-trips, and device/app
    // diagnostics. No browser metrics are shown or invented.
    val attempts = remember(refreshTick) { HttpAttemptMetrics.snapshot() }
    val avgMs = if (attempts.isEmpty()) null else attempts.sumOf { it.elapsedMs } / attempts.size
    val slowestMs = attempts.maxOfOrNull { it.elapsedMs }
    val failures = attempts.count { it.statusCode == null || (it.statusCode ?: 0) >= 400 }
    val runtime = Runtime.getRuntime()
    val usedHeapMb = (runtime.totalMemory() - runtime.freeMemory()) / (1024 * 1024)
    val maxHeapMb = runtime.maxMemory() / (1024 * 1024)

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxSize(),
    ) {
        item {
            DevCard {
                Text("Performance & Diagnostics", color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                Text(
                    "Measured on this device only: HTTP attempt timings, live API/database ping, and app diagnostics.",
                    style = MaterialTheme.typography.bodySmall,
                    color = DevPalette.InkMuted,
                )
                Spacer(modifier = Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    DevMiniMetric("Attempts", attempts.size.toString(), false, Modifier.weight(1f))
                    DevMiniMetric("Avg", avgMs?.let { "${it}ms" } ?: "-", false, Modifier.weight(1f))
                    DevMiniMetric("Slowest", slowestMs?.let { "${it}ms" } ?: "-", (slowestMs ?: 0) >= 2000, Modifier.weight(1f))
                    DevMiniMetric("Failed", failures.toString(), failures > 0, Modifier.weight(1f))
                }
                Spacer(modifier = Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(onClick = onPing, enabled = !isLoading, modifier = Modifier.weight(1f)) {
                        Text(if (isLoading) "Pinging..." else "Ping API + Database")
                    }
                    OutlinedButton(onClick = onClearAttempts, modifier = Modifier.weight(1f)) {
                        Text("Clear Attempts")
                    }
                }
            }
        }
        item {
            DevCard {
                Text("Live Ping (measured round-trip)", color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    "Developer health: ${healthPingMs?.let { "${it}ms" } ?: "not measured yet"}" +
                        (healthPingError?.let { " · $it" } ?: "") +
                        (health?.let { " · overall ${it.overall}" } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = DevPalette.InkMuted,
                )
                Text(
                    "Database health: ${dbPingMs?.let { "${it}ms" } ?: "not measured yet"}" +
                        (dbPingError?.let { " · $it" } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = DevPalette.InkMuted,
                )
                health?.services?.forEach { svc ->
                    Text(
                        "${svc.label.ifBlank { svc.id }}: ${svc.status}" + (svc.latencyMs?.let { " · ${it}ms server probe" } ?: ""),
                        style = MaterialTheme.typography.bodySmall,
                        color = DevPalette.InkMuted,
                    )
                }
            }
        }
        item {
            DevCard {
                Text("Device & App", color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                Spacer(modifier = Modifier.height(6.dp))
                Text("App: ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE}) · $buildEnvironment", style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
                Text("API: $apiBaseUrl", style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
                Text(
                    "Device: ${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL} · Android ${android.os.Build.VERSION.RELEASE} (API ${android.os.Build.VERSION.SDK_INT})",
                    style = MaterialTheme.typography.bodySmall,
                    color = DevPalette.InkMuted,
                )
                Text("Heap: ${usedHeapMb}MB used / ${maxHeapMb}MB max", style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
            }
        }
        if (attempts.isEmpty()) {
            item { DevEmptyState("No HTTP attempts recorded yet in this app session. Use the app, then return here.") }
        } else {
            items(attempts, key = { "${it.atEpochMs}-${it.method}-${it.path}-${it.elapsedMs}" }) { attempt ->
                DevCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("${attempt.method} ${attempt.path}", color = DevPalette.Ink, fontWeight = FontWeight.SemiBold)
                            Text(
                                attempt.error?.let { "Error: $it" } ?: "HTTP ${attempt.statusCode}",
                                style = MaterialTheme.typography.labelSmall,
                                color = DevPalette.InkMuted,
                            )
                        }
                        Text(
                            "${attempt.elapsedMs}ms",
                            style = MaterialTheme.typography.labelMedium,
                            color = if (attempt.elapsedMs >= 2000) DevPalette.WarnFg else DevPalette.Accent,
                            fontFamily = JetBrainsMonoFont,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DevCard(
    borderColor: Color = DevPalette.Border,
    content: @Composable () -> Unit,
) {
    Surface(
        color = DevPalette.Surface,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, borderColor),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            content()
        }
    }
}

@Composable
private fun DevBanner(text: String, isError: Boolean, onDismiss: () -> Unit) {
    Surface(
        color = if (isError) DevPalette.ProdBg else DevPalette.HealthyBg,
        border = BorderStroke(1.dp, if (isError) DevPalette.ProdBorder else DevPalette.HealthyFg),
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
        shape = RoundedCornerShape(8.dp),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = if (isError) Icons.Outlined.ErrorOutline else Icons.Outlined.CheckCircle,
                contentDescription = null,
                tint = if (isError) DevPalette.ProdFg else DevPalette.HealthyFg,
                modifier = Modifier.size(16.dp),
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(text, style = MaterialTheme.typography.bodySmall, color = DevPalette.Ink, modifier = Modifier.weight(1f))
            IconButton(onClick = onDismiss) {
                Icon(Icons.Outlined.Close, contentDescription = "Dismiss", tint = DevPalette.InkMuted, modifier = Modifier.size(16.dp))
            }
        }
    }
}

@Composable
private fun DevEmptyState(text: String) {
    Box(modifier = Modifier.fillMaxWidth().padding(vertical = 36.dp), contentAlignment = Alignment.Center) {
        Text(text, style = MaterialTheme.typography.bodySmall, color = DevPalette.InkMuted)
    }
}

@Composable
private fun devChipColors(isDanger: Boolean) = FilterChipDefaults.filterChipColors(
    containerColor = DevPalette.SurfaceElevated,
    labelColor = DevPalette.InkMuted,
    selectedContainerColor = if (isDanger) DevPalette.ProdBg else DevPalette.UatBlueBg,
    selectedLabelColor = if (isDanger) DevPalette.ProdFg else DevPalette.Accent,
)

@Composable
private fun devTextFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = DevPalette.Ink,
    unfocusedTextColor = DevPalette.Ink,
    focusedBorderColor = DevPalette.Accent,
    unfocusedBorderColor = DevPalette.Border,
    focusedLabelColor = DevPalette.Accent,
    unfocusedLabelColor = DevPalette.InkMuted,
    cursorColor = DevPalette.Accent,
)

private fun formatBytes(bytes: Long): String = when {
    bytes >= 1_048_576L -> "%.1f MB".format(bytes / 1_048_576.0)
    bytes >= 1_024L -> "%.1f KB".format(bytes / 1_024.0)
    else -> "$bytes B"
}
