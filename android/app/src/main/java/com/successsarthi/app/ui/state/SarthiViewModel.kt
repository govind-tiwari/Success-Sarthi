package com.successsarthi.app.ui.state

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.successsarthi.app.AppContainer
import com.successsarthi.app.attendance.AttendanceOutcome
import com.successsarthi.app.attendance.AttendanceProcessResult
import com.successsarthi.app.attendance.AttendanceSessionOption
import com.successsarthi.app.config.AppEnvironmentConfig
import com.successsarthi.app.data.ImageUploadPolicy
import com.successsarthi.app.data.model.AcademicAttachment
import com.successsarthi.app.data.model.AcademicItem
import com.successsarthi.app.data.model.AdminConsoleData
import com.successsarthi.app.data.model.AdminEnrollFeeRequest
import com.successsarthi.app.data.model.AdminStudentFeeOverviewResponse
import com.successsarthi.app.data.model.AdmissionRecord
import com.successsarthi.app.data.model.AdmissionSubmitRequest
import com.successsarthi.app.data.model.AttendanceEvent
import com.successsarthi.app.data.model.BillLineItem
import com.successsarthi.app.data.model.BillingSettingsDto
import com.successsarthi.app.data.model.CardReaderDevice
import com.successsarthi.app.data.model.ErpSnapshot
import com.successsarthi.app.data.model.FeeAllocationInputDto
import com.successsarthi.app.data.model.FeeBill
import com.successsarthi.app.data.model.FeeOfferDto
import com.successsarthi.app.data.model.FeePaymentSubmissionDto
import com.successsarthi.app.data.model.FeePaymentSubmissionRequest
import com.successsarthi.app.data.model.FeeQuoteDto
import com.successsarthi.app.data.model.FeeQuoteRequest
import com.successsarthi.app.data.model.FeeReceiptDto
import com.successsarthi.app.data.model.FeeChangeRequestDto
import com.successsarthi.app.data.model.FeeReminderResponse
import com.successsarthi.app.data.model.StudentFeeUpdateRequest
import com.successsarthi.app.data.model.GenerateMonthlyBillingRequest
import com.successsarthi.app.data.model.GenerateMonthlyBillingResponse
import com.successsarthi.app.data.model.HealthStatus
import com.successsarthi.app.data.model.InventoryItem
import com.successsarthi.app.data.model.NoticeRecord
import com.successsarthi.app.data.model.newRecordId
import com.successsarthi.app.data.model.Permissions
import com.successsarthi.app.data.model.PortalModuleKey
import com.successsarthi.app.data.model.PublicClassSummary
import com.successsarthi.app.data.model.PublicContentItem
import com.successsarthi.app.data.model.PublicToppers
import com.successsarthi.app.data.model.SchoolClass
import com.successsarthi.app.data.model.SchoolSettings
import com.successsarthi.app.data.model.ReminderChannelsDto
import com.successsarthi.app.data.model.SendFeeReminderRequest
import com.successsarthi.app.data.model.SmsStatusDto
import com.successsarthi.app.data.model.smsReminderLabel
import com.successsarthi.app.data.model.unknownFeeBannerText
import com.successsarthi.app.data.model.StaffRecord
import com.successsarthi.app.data.model.StudentFeeOverviewResponse
import com.successsarthi.app.data.model.StudentPortalData
import com.successsarthi.app.data.model.StudentRecord
import com.successsarthi.app.data.model.SubmitMarksRequest
import com.successsarthi.app.data.model.WebsiteConfig
import com.successsarthi.app.data.model.areSectionsEnabled
import com.successsarthi.app.data.model.currentMonthIso
import com.successsarthi.app.data.model.formatClassLabel
import com.successsarthi.app.data.model.normalizeGuardianPhones
import com.successsarthi.app.data.model.rupeesTextToPaise
import com.successsarthi.app.data.model.splitClassTag
import com.successsarthi.app.data.model.todayIsoDateLocal
import com.successsarthi.app.data.model.tomorrowIsoDate
import com.successsarthi.app.data.session.StoredStaffSession
import com.successsarthi.app.data.session.StoredStudentSession
import com.successsarthi.app.nfc.hce.VirtualCardStateHolder
import com.successsarthi.app.nfc.models.CardReadResult
import com.successsarthi.app.nfc.protocol.ApduProtocol
import com.successsarthi.app.notifications.InAppNotificationItem
import com.successsarthi.app.notifications.NotificationEventBus
import com.successsarthi.app.notifications.SarthiNotificationHelper
import com.successsarthi.app.ui.components.UploadedMediaResult
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

const val ROLE_PREVIEW_READ_ONLY_MESSAGE =
    "Role preview is read-only. Exit role preview from the top menu to make changes as Owner."

enum class AppRoute {
    PUBLIC_HOME,
    FORCE_PASSWORD_RESET,
    STUDENT_PORTAL,
    STAFF_PORTAL,
    NFC_READER,
    VIRTUAL_CARD,
}

data class SarthiUiState(
    val route: AppRoute = AppRoute.PUBLIC_HOME,
    val envConfig: AppEnvironmentConfig,
    val providerLabel: String,
    val isLoading: Boolean = false,
    val isRefreshing: Boolean = false,
    val statusMessage: String? = null,
    val errorMessage: String? = null,

    // Public website data
    val publicContent: List<PublicContentItem> = emptyList(),
    val publicGallery: List<PublicContentItem> = emptyList(),
    val publicClasses: List<PublicClassSummary> = emptyList(),
    val publicSettings: SchoolSettings = SchoolSettings(),
    val publicToppers: PublicToppers = PublicToppers(),
    val publicStudentCount: Int = 0,
    val publicClassCount: Int = 0,
    val isOffline: Boolean = false,
    val offlineBannerVisible: Boolean = false,
    val healthStatus: HealthStatus? = null,
    val healthLoading: Boolean = false,
    val admissionSubmitting: Boolean = false,
    val admissionFeedback: String? = null,
    val admissionFeedbackIsError: Boolean = false,

    // Auth modal & session state
    val loginModalOpen: Boolean = false,
    val authLoading: Boolean = false,
    val authError: String? = null,
    val studentSession: StoredStudentSession? = null,
    val staffSession: StoredStaffSession? = null,
    val voluntaryPasswordChangeOpen: Boolean = false,

    // Student Portal state
    val studentPortal: StudentPortalData? = null,

    // Staff / Teacher / Executive / Owner ERP state
    val erpSnapshot: ErpSnapshot? = null,
    val adminConsole: AdminConsoleData? = null,
    /** Owner role-preview (read-only). Null = acting as the real role. */
    val previewRole: String? = null,
    val lastScannedNfcCode: String? = null,

    // Dedicated NFC Reader (Mode A) & Virtual Card (Mode B) state
    val previousRouteBeforeNfc: AppRoute = AppRoute.STAFF_PORTAL,
    val availableReaders: List<CardReaderDevice> = emptyList(),
    val selectedReaderId: String = "",
    val availableSessions: List<AttendanceSessionOption> = emptyList(),
    val selectedSessionId: String = "",
    val nfcProcessingTap: Boolean = false,
    val isSyncingOffline: Boolean = false,
    val busyKeys: Set<String> = emptySet(),
    val offlineQueueEnabled: Boolean = true,
    val simulateOffline: Boolean = false,
    val voiceAlertsEnabled: Boolean = true,
    val pendingOfflineTapsCount: Int = 0,
    val lastAttendanceResult: AttendanceProcessResult? = null,
    val attendancePopupResult: AttendanceProcessResult? = null,
    val nfcScanHistory: List<AttendanceProcessResult> = emptyList(),

    // Persistent In-App Notification Centre & FCM Deep-Link state
    val notificationSheetOpen: Boolean = false,
    val notificationItems: List<InAppNotificationItem> = emptyList(),
    val unreadNotificationCount: Int = 0,
    val notificationsLoading: Boolean = false,
    val notificationsHasMore: Boolean = false,
    val notificationsCategory: String = "all",
    val notificationsError: String? = null,
    val pendingDeepLinkRoute: String? = null,

    // Fee Management, QR Payments, Offers & Receipts state (integer paise)
    val publicFeeOffers: List<FeeOfferDto> = emptyList(),
    val publicFeeOffersLoading: Boolean = false,
    val studentFeeOverview: StudentFeeOverviewResponse? = null,
    val studentFeeLoading: Boolean = false,
    val studentFeeError: String? = null,
    val activeFeeQuote: FeeQuoteDto? = null,
    val feeQuoteLoading: Boolean = false,
    val lastFeeSubmission: FeePaymentSubmissionDto? = null,
    val activeFeeReceipt: FeeReceiptDto? = null,
    val feeReceiptLoading: Boolean = false,
    val adminBillingSettings: BillingSettingsDto = BillingSettingsDto(),
    val adminFeeOffers: List<FeeOfferDto> = emptyList(),
    val adminFeeSubmissions: List<FeePaymentSubmissionDto> = emptyList(),
    val adminStudentFeeOverview: AdminStudentFeeOverviewResponse? = null,
    val adminFeeLoading: Boolean = false,
    val adminFeeError: String? = null,
    val smsStatus: SmsStatusDto? = null,
    val smsStatusError: String? = null,
    val lastMonthlyBillingResult: GenerateMonthlyBillingResponse? = null,
) {
    fun isBusy(key: String): Boolean = key in busyKeys
}

class SarthiViewModel(
    private val container: AppContainer,
) : ViewModel() {

    private val repo = container.repository
    private val sessionStore = container.sessionStore
    private val googleAuth = container.googleAuthClient
    private val attendanceProcessor = container.attendanceProcessor
    private val notificationRepo = container.notificationRepository

    private val _uiState = MutableStateFlow(
        SarthiUiState(
            envConfig = container.envConfig,
            providerLabel = repo.providerLabel,
        )
    )
    val uiState: StateFlow<SarthiUiState> = _uiState.asStateFlow()

    fun isRolePreviewing(): Boolean = _uiState.value.previewRole != null

    /**
     * Sets/clears owner role-preview. Only an approved owner (not super
     * admin) may preview; previewing never changes the server token role.
     */
    fun setPreviewRole(role: String?) {
        val staff = _uiState.value.staffSession
        val canPreview = Permissions.isOwner(staff?.role) &&
            Permissions.isApproved(staff?.approvalStatus) &&
            !Permissions.isSuperAdmin(staff?.role)
        val next = if (canPreview && role != null && !Permissions.isOwner(role)) role else null
        _uiState.update {
            it.copy(
                previewRole = next,
                statusMessage = if (next != null) {
                    "Previewing as ${Permissions.roleDisplayLabel(next)}. $ROLE_PREVIEW_READ_ONLY_MESSAGE"
                } else if (it.previewRole != null) {
                    "Exited role preview. You are acting as Owner."
                } else {
                    it.statusMessage
                },
                errorMessage = null,
            )
        }
    }

    /** ViewModel-level write guard for every mutation path while previewing. */
    fun blockIfRolePreviewing(): Boolean {
        if (_uiState.value.previewRole == null) return false
        _uiState.update { it.copy(errorMessage = ROLE_PREVIEW_READ_ONLY_MESSAGE) }
        return true
    }

    /**
     * Client-side snapshot filtering for role preview, mirroring the server
     * snapshot role collections (src/app/api/uat/erp/route.ts) as far as the
     * Android model allows. Preview data therefore matches what that role
     * would receive from the server, not the owner's full snapshot.
     */
    fun filteredSnapshotForPreview(snapshot: ErpSnapshot): ErpSnapshot {
        val preview = _uiState.value.previewRole ?: return snapshot
        fun can(module: PortalModuleKey): Boolean =
            Permissions.canAccessModule(preview, "approved", module)
        val people = can(PortalModuleKey.PEOPLE)
        val attendance = can(PortalModuleKey.ATTENDANCE)
        val academics = can(PortalModuleKey.ACADEMICS)
        val billing = can(PortalModuleKey.BILLING)
        val operations = can(PortalModuleKey.OPERATIONS)
        val notices = can(PortalModuleKey.NOTICES)
        val adminConsole = Permissions.canReadAdminConsole(preview, "approved")
        val isParent = preview.trim().lowercase() in setOf("parent", "student_parent")
        val settings = if (isParent) {
            snapshot.settings.copy(
                dbProvider = "",
                r2BucketName = "",
                r2PublicBaseUrl = "",
                schoolGstin = "",
                studentIdPrefix = "",
                studentIdNextSeq = 0,
                studentIdPadding = 0,
                studentIdSuffix = "",
                coachingIdPrefix = null,
                coachingIdNextSeq = null,
                coachingIdPadding = null,
                coachingIdSuffix = null,
                websiteDraft = null,
                websiteHistory = null,
            )
        } else {
            snapshot.settings.copy(websiteDraft = null, websiteHistory = null)
        }
        return snapshot.copy(
            role = preview,
            settings = settings,
            classes = if (people || attendance || academics) snapshot.classes else emptyList(),
            students = if (people || attendance || academics) snapshot.students else emptyList(),
            staff = if (people || attendance) snapshot.staff else emptyList(),
            admissions = if (people) snapshot.admissions else emptyList(),
            readers = if (people) snapshot.readers else emptyList(),
            attendance = if (attendance) snapshot.attendance else emptyList(),
            inventory = if (operations) snapshot.inventory else emptyList(),
            bills = if (billing) snapshot.bills else emptyList(),
            notices = if (notices) snapshot.notices else emptyList(),
            academics = if (academics) snapshot.academics else emptyList(),
            audit_logs = if (adminConsole) snapshot.audit_logs else emptyList(),
            users = if (adminConsole) snapshot.users else emptyList(),
        )
    }

    private val connectivityRegistered = AtomicBoolean(false)
    private val backendWarmedUp = AtomicBoolean(false)
    private var connectivityManagerRef: ConnectivityManager? = null
    private var networkCallbackRef: ConnectivityManager.NetworkCallback? = null
    private var lastObservedOffline: Boolean? = null
    private var offlineBannerDismissJob: Job? = null
    private var lastSilentRefreshAtMs: Long = 0L
    private val tokenRefreshMutex = Mutex()

    // Realtime propagation: foreground polling is version-checked on the
    // server (ETag/304 for the ERP snapshot), so an unchanged poll is
    // cheap and any other user's save appears within one poll interval
    // plus request time. Resume/push refresh immediately (short throttle),
    // and own saves trigger an immediate authoritative refetch (see
    // scheduleAuthoritativeRefetch), so local optimistic merges are only
    // ever a bridge to the server copy, never the final state.
    private var staffRefreshJob: Job? = null
    private var staffRefreshPending: Boolean = false
    private var studentRefreshJob: Job? = null
    private var studentRefreshPending: Boolean = false
    private var authoritativeRefetchJob: Job? = null
    private var pollCycle: Long = 0L
    private var lastAdminBillingStatusFilter: String = "pending_verification"
    private var adminBillingLoaded: Boolean = false
    private var studentFeeOverviewLoaded: Boolean = false

    companion object {
        /** Foreground staff/student sync interval. */
        const val REALTIME_POLL_INTERVAL_MS: Long = 12_000L
        /** Public home refreshes every Nth poll (~36s). */
        const val PUBLIC_POLL_EVERY_CYCLES: Long = 3L
    }

    // Pending CSV import records with already-allocated IDs, kept so a
    // retry of the same file reuses the same record/Login IDs instead of
    // allocating new ones or duplicating students.
    private var pendingCsvImportKey: Int? = null
    private var pendingCsvImportRecords: List<StudentRecord> = emptyList()
    private var pendingCsvImportDoneChunks: Int = 0

    init {
        viewModelScope.launch {
            val queued = attendanceProcessor.getPendingQueue().size
            _uiState.update { it.copy(pendingOfflineTapsCount = queued) }
            val restoredToPortal = restoreExistingSession()
            if (!restoredToPortal) {
                loadPublicHome()
            }
            if (queued > 0 && !_uiState.value.isOffline) {
                autoSyncPendingNfcQueue()
            }
        }
        viewModelScope.launch {
            NotificationEventBus.incomingEvents.collect {
                refreshNotifications(reset = true)
                refreshActiveSessionSilently(minIntervalMs = 2_000L)
            }
        }
        viewModelScope.launch {
            while (true) {
                delay(REALTIME_POLL_INTERVAL_MS)
                pollActiveData()
            }
        }
    }

    /**
     * One foreground sync tick. Skipped while offline, while a refresh is
     * already running, or while any mutation is in flight (the mutation's
     * own authoritative refetch runs when it finishes), so a poll can
     * never overwrite an in-progress save with a pre-save snapshot.
     */
    private fun pollActiveData() {
        val state = _uiState.value
        if (state.isOffline || state.isRefreshing || state.busyKeys.isNotEmpty()) return
        pollCycle += 1
        when {
            state.staffSession != null && Permissions.isApproved(state.staffSession.approvalStatus) -> {
                lastSilentRefreshAtMs = System.currentTimeMillis()
                refreshStaffWorkspace(silent = true)
                if (adminBillingLoaded) {
                    loadAdminBillingData(lastAdminBillingStatusFilter, silent = true)
                }
                if (!state.notificationsLoading) {
                    refreshNotifications(reset = true)
                }
            }
            state.studentSession != null && !state.studentSession.mustChangePassword -> {
                lastSilentRefreshAtMs = System.currentTimeMillis()
                refreshStudentPortal(silent = true)
                if (studentFeeOverviewLoaded) {
                    loadStudentFeeOverview(silent = true)
                }
                if (!state.notificationsLoading) {
                    refreshNotifications(reset = true)
                }
            }
            state.route == AppRoute.PUBLIC_HOME && pollCycle % PUBLIC_POLL_EVERY_CYCLES == 0L -> {
                loadPublicHome(silent = true)
            }
        }
    }

    /**
     * Immediate authoritative refetch after an own save/delete/conflict.
     * Debounced briefly to coalesce multi-step saves (bill + side effects,
     * gallery batch) into one snapshot load, and forced: if a refresh is
     * already in flight from before the save, another one is queued after
     * it instead of trusting its possibly pre-save result.
     */
    fun scheduleAuthoritativeRefetch() {
        authoritativeRefetchJob?.cancel()
        authoritativeRefetchJob = viewModelScope.launch {
            delay(250L)
            val state = _uiState.value
            if (state.isOffline) return@launch
            when {
                state.staffSession != null &&
                    Permissions.isApproved(state.staffSession.approvalStatus) -> {
                    lastSilentRefreshAtMs = System.currentTimeMillis()
                    refreshStaffWorkspace(silent = true, force = true)
                    if (adminBillingLoaded) {
                        loadAdminBillingData(lastAdminBillingStatusFilter, silent = true)
                    }
                }
                state.studentSession != null && !state.studentSession.mustChangePassword -> {
                    lastSilentRefreshAtMs = System.currentTimeMillis()
                    refreshStudentPortal(silent = true, force = true)
                    if (studentFeeOverviewLoaded) {
                        loadStudentFeeOverview(silent = true)
                    }
                }
                state.route == AppRoute.PUBLIC_HOME -> loadPublicHome(silent = true)
            }
        }
    }

    /**
     * Silently refreshes the active portal session on resume or push event,
     * throttled to avoid redundant network bursts.
     */
    fun refreshActiveSessionSilently(minIntervalMs: Long = 2_000L) {
        val state = _uiState.value
        if (state.isOffline || state.isRefreshing || state.busyKeys.isNotEmpty()) return
        val now = System.currentTimeMillis()
        if (now - lastSilentRefreshAtMs < minIntervalMs) return

        val staff = state.staffSession
        val student = state.studentSession
        when {
            staff != null && Permissions.isApproved(staff.approvalStatus) -> {
                lastSilentRefreshAtMs = now
                refreshStaffWorkspace(silent = true)
                if (adminBillingLoaded) {
                    loadAdminBillingData(lastAdminBillingStatusFilter, silent = true)
                }
            }
            student != null && !student.mustChangePassword -> {
                lastSilentRefreshAtMs = now
                refreshStudentPortal(silent = true)
                if (studentFeeOverviewLoaded) {
                    loadStudentFeeOverview(silent = true)
                }
            }
            state.route == AppRoute.PUBLIC_HOME -> {
                lastSilentRefreshAtMs = now
                loadPublicHome(silent = true)
            }
        }
    }

    fun ensureConnectivityObserver(context: Context) {
        if (!connectivityRegistered.compareAndSet(false, true)) return
        val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return
        connectivityManagerRef = cm

        fun computeIsOffline(): Boolean {
            val active = cm.activeNetwork ?: return true
            val caps = cm.getNetworkCapabilities(active) ?: return true
            return !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        }

        val initialOffline = computeIsOffline()
        lastObservedOffline = initialOffline
        _uiState.update { it.copy(isOffline = initialOffline) }
        if (!initialOffline) {
            viewModelScope.launch { autoSyncPendingNfcQueue() }
        }

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                handleConnectivityState(nowOffline = false)
            }

            override fun onLost(network: Network) {
                handleConnectivityState(nowOffline = computeIsOffline())
            }

            override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
                val hasInternet = networkCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                handleConnectivityState(nowOffline = !hasInternet)
            }
        }
        networkCallbackRef = callback
        runCatching { cm.registerDefaultNetworkCallback(callback) }
    }

    private fun handleConnectivityState(nowOffline: Boolean) {
        val prev = lastObservedOffline
        lastObservedOffline = nowOffline
        if (prev == nowOffline) return

        if (nowOffline) {
            _uiState.update { it.copy(isOffline = true) }
            if (prev == false) {
                showOfflineNoticeWithAutoDismiss()
            }
        } else {
            offlineBannerDismissJob?.cancel()
            _uiState.update { it.copy(isOffline = false, offlineBannerVisible = false) }
            if (prev == true) {
                viewModelScope.launch { autoSyncPendingNfcQueue() }
                // Back online: sync now instead of waiting for the poll.
                lastSilentRefreshAtMs = 0L
                refreshActiveSessionSilently(minIntervalMs = 0L)
            }
        }
    }

    private fun showOfflineNoticeWithAutoDismiss() {
        offlineBannerDismissJob?.cancel()
        _uiState.update { it.copy(offlineBannerVisible = true) }
        offlineBannerDismissJob = viewModelScope.launch {
            delay(12_000L)
            _uiState.update { it.copy(offlineBannerVisible = false) }
        }
    }

    fun dismissOfflineBanner() {
        offlineBannerDismissJob?.cancel()
        _uiState.update { it.copy(offlineBannerVisible = false) }
    }

    private suspend fun autoSyncPendingNfcQueue() {
        if (isRolePreviewing()) return
        val state = _uiState.value
        val staff = state.staffSession ?: return
        if (!Permissions.isApproved(staff.approvalStatus)) return
        if (state.isSyncingOffline) return
        val pending = attendanceProcessor.getPendingQueue()
        if (pending.isEmpty()) return
        syncPendingNfcQueueInternal(silent = true)
    }

    private suspend fun restoreExistingSession(): Boolean {
        val student = sessionStore.getStudentSession()
        if (student != null) {
            _uiState.update { it.copy(studentSession = student) }
            if (student.mustChangePassword) {
                _uiState.update { it.copy(route = AppRoute.FORCE_PASSWORD_RESET) }
            } else {
                refreshStudentPortal(student.token, navigateToPortal = true)
            }
            return true
        }

        val staff = sessionStore.getStaffSession()
        if (staff != null) {
            val activeSession = maybeRefreshStaffToken(staff)
            _uiState.update { it.copy(staffSession = activeSession) }
            if (Permissions.isApproved(activeSession.approvalStatus)) {
                _uiState.update { it.copy(route = AppRoute.STAFF_PORTAL) }
                refreshStaffWorkspace(activeSession.idToken)
                return true
            }
        }
        return false
    }

    private fun isJwtExpiredOrExpiringSoon(idToken: String, skewMs: Long = 5 * 60 * 1000L): Boolean {
        val parts = idToken.split('.')
        if (parts.size < 2) return true
        return try {
            val decoded = Base64.decode(
                parts[1],
                Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING,
            )
            val expSec = JSONObject(String(decoded, Charsets.UTF_8)).optLong("exp", 0L)
            if (expSec <= 0L) true
            else (expSec * 1000L) <= (System.currentTimeMillis() + skewMs)
        } catch (_: Exception) {
            true
        }
    }

    private suspend fun maybeRefreshStaffToken(session: StoredStaffSession): StoredStaffSession {
        // Fast path: reuse valid ID token so we avoid an extra securetoken network round-trip
        // and let the server hit its verifiedTokenCache instead of re-calling Firebase lookup.
        if (session.idToken.isNotBlank() && !isJwtExpiredOrExpiringSoon(session.idToken)) {
            return session
        }
        return tokenRefreshMutex.withLock {
            val latest = _uiState.value.staffSession?.takeIf { it.userId == session.userId } ?: session
            if (latest.idToken.isNotBlank() && !isJwtExpiredOrExpiringSoon(latest.idToken)) {
                return@withLock latest
            }
            val refreshed = googleAuth.refreshIdToken(latest.refreshToken) ?: return@withLock latest
            val updated = latest.copy(idToken = refreshed.first, refreshToken = refreshed.second)
            sessionStore.saveStaffSession(updated)
            _uiState.update { state ->
                if (state.staffSession?.userId == updated.userId) {
                    state.copy(staffSession = updated)
                } else {
                    state
                }
            }
            updated
        }
    }

    fun clearBanner() {
        _uiState.update { it.copy(statusMessage = null, errorMessage = null) }
    }

    fun openLoginModal() {
        _uiState.update { it.copy(loginModalOpen = true, authError = null) }
    }

    fun closeLoginModal() {
        _uiState.update { it.copy(loginModalOpen = false, authError = null) }
    }

    fun navigateToHome() {
        _uiState.update {
            it.copy(
                route = AppRoute.PUBLIC_HOME,
                voluntaryPasswordChangeOpen = false,
                errorMessage = null,
            )
        }
        loadPublicHome()
    }

    fun openCurrentPortalIfSignedIn() {
        val state = _uiState.value
        when {
            state.studentSession != null && state.studentSession.mustChangePassword -> {
                _uiState.update { it.copy(route = AppRoute.FORCE_PASSWORD_RESET) }
            }
            state.studentSession != null -> {
                _uiState.update { it.copy(route = AppRoute.STUDENT_PORTAL) }
            }
            state.staffSession != null && Permissions.isApproved(state.staffSession.approvalStatus) -> {
                _uiState.update { it.copy(route = AppRoute.STAFF_PORTAL) }
            }
            else -> openLoginModal()
        }
    }

    fun openVoluntaryPasswordChange() {
        _uiState.update { it.copy(voluntaryPasswordChangeOpen = true) }
    }

    fun closeVoluntaryPasswordChange() {
        _uiState.update { it.copy(voluntaryPasswordChangeOpen = false) }
    }

    fun loadPublicHome(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) {
                _uiState.update { it.copy(isLoading = true) }
            }
            try {
                val overview = repo.loadPublicOverview()
                _uiState.update {
                    it.copy(
                        publicContent = overview.items,
                        publicGallery = overview.gallery,
                        publicClasses = overview.classes,
                        publicSettings = overview.settings,
                        publicToppers = overview.toppers,
                        publicStudentCount = overview.studentCount,
                        publicClassCount = overview.classCount,
                        isLoading = false,
                    )
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                if (!silent) {
                    try {
                        val items = repo.loadPublicContent()
                        _uiState.update { it.copy(publicContent = items, isLoading = false) }
                    } catch (_: Exception) {
                        // Public campus cards still render bundled photography if offline
                        _uiState.update { it.copy(isLoading = false) }
                    }
                }
                // Silent poll failure keeps the last good public data.
            }
            if (!silent) {
                checkServerHealth()
            }
        }
    }

    fun checkServerHealth() {
        viewModelScope.launch {
            _uiState.update { it.copy(healthLoading = true) }
            try {
                val health = repo.checkHealth()
                _uiState.update { it.copy(healthStatus = health, healthLoading = false) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        healthStatus = HealthStatus(ok = false, error = e.message ?: "Unreachable"),
                        healthLoading = false,
                    )
                }
            }
        }
    }

    fun warmupBackend() {
        if (!backendWarmedUp.compareAndSet(false, true)) return
        viewModelScope.launch {
            runCatching { container.apiClient.get("/api/health?probe=db") }
                .onFailure { backendWarmedUp.set(false) }
        }
    }

    fun submitAdmissionEnquiry(
        applicantName: String,
        targetClass: String,
        guardianName: String,
        phone: String,
        email: String,
        notes: String,
    ) {
        if (blockIfRolePreviewing()) return
        submitAdmissionEnquiryWithDocument(
            applicantName = applicantName,
            targetClass = targetClass,
            guardianName = guardianName,
            phone = phone,
            email = email,
            notes = notes,
            documentKey = null,
            documentName = null,
        )
    }

    fun submitAdmissionEnquiryWithDocument(
        applicantName: String,
        targetClass: String,
        guardianName: String,
        phone: String,
        email: String,
        notes: String,
        documentKey: String?,
        documentName: String?,
        onSuccess: () -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) return
        if (applicantName.isBlank() || guardianName.isBlank() || phone.trim().length < 8) {
            _uiState.update {
                it.copy(
                    admissionFeedback = "Please enter student name, guardian name, and a valid mobile number.",
                    admissionFeedbackIsError = true,
                )
            }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(admissionSubmitting = true, admissionFeedback = null) }
            try {
                val res = repo.submitAdmission(
                    AdmissionSubmitRequest(
                        applicantName = applicantName.trim(),
                        targetClass = targetClass.trim(),
                        guardianName = guardianName.trim(),
                        phone = phone.trim(),
                        email = email.trim(),
                        notes = notes.trim(),
                        documentKey = documentKey?.takeIf { k -> k.isNotBlank() },
                        documentName = documentName?.takeIf { n -> n.isNotBlank() },
                    )
                )
                _uiState.update {
                    it.copy(
                        admissionSubmitting = false,
                        admissionFeedback = "Enquiry received (${res.id}) and saved via ${res.storedIn}.",
                        admissionFeedbackIsError = false,
                    )
                }
                onSuccess()
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        admissionSubmitting = false,
                        admissionFeedback = e.message ?: "Could not submit enquiry.",
                        admissionFeedbackIsError = true,
                    )
                }
            }
        }
    }

    fun studentLogin(loginId: String, password: String) {
        if (loginId.isBlank() || password.isBlank()) {
            _uiState.update { it.copy(authError = "Enter both Student ID and password.") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(authLoading = true, authError = null) }
            try {
                val resp = repo.studentLogin(loginId.trim(), password)
                if (!resp.ok || resp.token.isBlank() || resp.student == null) {
                    _uiState.update {
                        it.copy(
                            authLoading = false,
                            authError = resp.error ?: "Invalid Student ID or password.",
                        )
                    }
                    return@launch
                }
                val session = StoredStudentSession(
                    token = resp.token,
                    studentId = resp.student.id,
                    loginId = resp.student.loginId,
                    mustChangePassword = resp.mustChangePassword,
                )
                sessionStore.clearStaffSession()
                sessionStore.saveStudentSession(session)
                _uiState.update {
                    it.copy(
                        authLoading = false,
                        loginModalOpen = false,
                        staffSession = null,
                        erpSnapshot = null,
                        studentSession = session,
                        route = if (resp.mustChangePassword) AppRoute.FORCE_PASSWORD_RESET else AppRoute.STUDENT_PORTAL,
                        statusMessage = if (resp.mustChangePassword) {
                            "Signed in. Please replace the default password to continue."
                        } else {
                            "Welcome back, ${resp.student.name}."
                        },
                    )
                }
                if (!resp.mustChangePassword) {
                    refreshStudentPortal(session.token, navigateToPortal = true)
                }
                registerDeviceFcmToken()
                refreshNotifications(reset = true)
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        authLoading = false,
                        authError = e.message ?: "Student sign-in failed.",
                    )
                }
            }
        }
    }

    fun changeStudentPassword(
        newPassword: String,
        currentPassword: String?,
        onResult: (Boolean, String?) -> Unit,
    ) {
        if (blockIfRolePreviewing()) { onResult(false, ROLE_PREVIEW_READ_ONLY_MESSAGE); return }
        val session = _uiState.value.studentSession ?: return
        val policyError = Permissions.validateNewStudentPassword(newPassword, session.loginId)
        if (policyError != null) {
            onResult(false, policyError)
            return
        }
        viewModelScope.launch {
            try {
                val resp = repo.changeStudentPassword(
                    token = session.token,
                    newPassword = newPassword,
                    currentPassword = currentPassword,
                )
                val updatedSession = session.copy(
                    token = resp.token.ifBlank { session.token },
                    mustChangePassword = false,
                )
                sessionStore.saveStudentSession(updatedSession)
                _uiState.update {
                    it.copy(
                        studentSession = updatedSession,
                        voluntaryPasswordChangeOpen = false,
                        route = AppRoute.STUDENT_PORTAL,
                        statusMessage = "Password updated successfully.",
                    )
                }
                refreshStudentPortal(updatedSession.token, navigateToPortal = true)
                onResult(true, null)
            } catch (e: Exception) {
                onResult(false, e.message ?: "Failed to update password.")
            }
        }
    }

    fun refreshStudentPortal(
        tokenOverride: String? = null,
        navigateToPortal: Boolean = false,
        silent: Boolean = false,
        force: Boolean = false,
    ) {
        val token = tokenOverride ?: _uiState.value.studentSession?.token ?: return
        if (studentRefreshJob?.isActive == true) {
            // A refresh started before an own save may return pre-save
            // data; queue one more instead of trusting it.
            if (force) studentRefreshPending = true
            return
        }
        studentRefreshJob = viewModelScope.launch {
            if (!silent) {
                _uiState.update { it.copy(isRefreshing = true, errorMessage = null) }
            }
            try {
                val data = repo.loadStudentPortal(token)
                // Ignore a late result for a signed-out / switched session.
                if (_uiState.value.studentSession?.token != token && tokenOverride == null) {
                    return@launch
                }
                _uiState.update {
                    it.copy(
                        isRefreshing = false,
                        studentPortal = data,
                        route = when {
                            data.mustChangePassword -> AppRoute.FORCE_PASSWORD_RESET
                            navigateToPortal -> AppRoute.STUDENT_PORTAL
                            else -> it.route
                        },
                    )
                }
                if (!silent) {
                    refreshNotifications(reset = true)
                    registerDeviceFcmToken()
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!silent) {
                    _uiState.update {
                        it.copy(
                            isRefreshing = false,
                            errorMessage = e.message ?: "Could not load student portal.",
                        )
                    }
                } else {
                    _uiState.update { it.copy(isRefreshing = false) }
                }
            } finally {
                studentRefreshJob = null
                if (studentRefreshPending) {
                    studentRefreshPending = false
                    refreshStudentPortal(silent = true)
                }
            }
        }
    }

    fun signInWithGoogle(activityContext: Context) {
        viewModelScope.launch {
            _uiState.update { it.copy(authLoading = true, authError = null) }
            try {
                val authRes = googleAuth.signInWithGoogle(activityContext)
                val synced = repo.syncStaffProfile(
                    idToken = authRes.idToken,
                    displayName = authRes.displayName,
                    isSignIn = true,
                )
                val session = StoredStaffSession(
                    idToken = authRes.idToken,
                    refreshToken = authRes.refreshToken,
                    userId = authRes.userId,
                    email = authRes.email,
                    displayName = authRes.displayName,
                    role = synced.role,
                    approvalStatus = synced.approvalStatus,
                )
                sessionStore.clearStudentSession()
                sessionStore.saveStaffSession(session)

                val approved = Permissions.isApproved(synced.approvalStatus)
                _uiState.update {
                    it.copy(
                        authLoading = false,
                        loginModalOpen = false,
                        studentSession = null,
                        studentPortal = null,
                        staffSession = session,
                        route = if (approved) AppRoute.STAFF_PORTAL else AppRoute.PUBLIC_HOME,
                        statusMessage = if (approved) {
                            "Signed in as ${Permissions.roleDisplayLabel(synced.role)}."
                        } else {
                            "Signed in. Waiting for Owner/Admin role assignment."
                        },
                    )
                }
                if (approved) {
                    refreshStaffWorkspace(session.idToken)
                }
                registerDeviceFcmToken()
                refreshNotifications(reset = true)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        authLoading = false,
                        authError = e.message ?: "Google Sign-In failed.",
                    )
                }
            }
        }
    }

    fun refreshStaffWorkspace(
        tokenOverride: String? = null,
        silent: Boolean = false,
        force: Boolean = false,
    ) {
        val currentSession = _uiState.value.staffSession ?: return
        if (staffRefreshJob?.isActive == true) {
            if (force) staffRefreshPending = true
            return
        }
        staffRefreshJob = viewModelScope.launch {
            if (!silent) {
                _uiState.update { it.copy(isRefreshing = true, errorMessage = null) }
            }
            try {
                val token = tokenOverride ?: maybeRefreshStaffToken(currentSession).idToken
                val prefetchAdmin = Permissions.canReadAdminConsole(currentSession.role, currentSession.approvalStatus)
                val (snapshot, prefetchedAdminData) = coroutineScope {
                    val snapshotDeferred = async { repo.loadErpSnapshot(token) }
                    val adminDeferred = if (prefetchAdmin) {
                        async {
                            try {
                                repo.loadAdminConsole(token)
                            } catch (e: kotlinx.coroutines.CancellationException) {
                                throw e
                            } catch (_: Exception) {
                                null
                            }
                        }
                    } else {
                        null
                    }
                    snapshotDeferred.await() to adminDeferred?.await()
                }
                // Ignore a late result after sign-out / account switch.
                if (_uiState.value.staffSession?.userId != currentSession.userId) {
                    return@launch
                }
                val updatedSession = currentSession.copy(
                    idToken = token,
                    role = snapshot.role.ifBlank { currentSession.role },
                    approvalStatus = snapshot.approvalStatus.ifBlank { currentSession.approvalStatus },
                )
                sessionStore.saveStaffSession(updatedSession)

                val canReadAdmin = Permissions.canReadAdminConsole(updatedSession.role, updatedSession.approvalStatus)
                val adminData = when {
                    !canReadAdmin -> null
                    // A failed admin-console poll keeps the last good data
                    // instead of blanking the Users module every cycle.
                    prefetchAdmin -> prefetchedAdminData ?: _uiState.value.adminConsole
                    else -> try {
                        repo.loadAdminConsole(token)
                    } catch (e: kotlinx.coroutines.CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        _uiState.value.adminConsole
                    }
                }

                _uiState.update {
                    it.copy(
                        isRefreshing = false,
                        staffSession = updatedSession,
                        erpSnapshot = snapshot,
                        adminConsole = adminData,
                        // Authoritative readers from the snapshot; the old
                        // ifEmpty kept deleted/unapproved readers forever.
                        availableReaders = if (snapshot.readers.isNotEmpty()) {
                            snapshot.readers
                        } else {
                            it.availableReaders
                        },
                        selectedReaderId = it.selectedReaderId.takeIf { id ->
                            snapshot.readers.any { r -> r.id == id && r.approved }
                        } ?: snapshot.readers.firstOrNull { r -> r.approved }?.id ?: it.selectedReaderId,
                        // Keep public branding in sync with settings saves
                        // made by any admin, not just this device.
                        publicSettings = snapshot.settings,
                    )
                }
                if (!silent) {
                    if (Permissions.canAccessModule(updatedSession.role, updatedSession.approvalStatus, PortalModuleKey.ATTENDANCE)) {
                        loadNfcReaderConfig()
                    }
                    refreshNotifications(reset = true)
                    registerDeviceFcmToken()
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!silent) {
                    _uiState.update {
                        it.copy(
                            isRefreshing = false,
                            errorMessage = e.message ?: "Failed to load ERP data.",
                        )
                    }
                } else {
                    // Poll failure: keep last good snapshot, no error spam.
                    _uiState.update { it.copy(isRefreshing = false) }
                }
            } finally {
                staffRefreshJob = null
                if (staffRefreshPending) {
                    staffRefreshPending = false
                    refreshStaffWorkspace(silent = true)
                }
            }
        }
    }

    fun signOut() {
        viewModelScope.launch {
            val existingBearer = _uiState.value.staffSession?.idToken
                ?: _uiState.value.studentSession?.token
            val fcmToken = sessionStore.getFcmToken()
            if (!existingBearer.isNullOrBlank() && fcmToken.isNotBlank()) {
                notificationRepo.unregisterFcmToken(existingBearer, fcmToken)
            }
            val studentToken = _uiState.value.studentSession?.token
            if (studentToken != null) {
                repo.studentLogout(studentToken)
            }
            VirtualCardStateHolder.clearOnSignOut()
            repo.invalidateSnapshotCache()
            adminBillingLoaded = false
            studentFeeOverviewLoaded = false
            sessionStore.clearStudentSession()
            sessionStore.clearStaffSession()
            _uiState.update {
                it.copy(
                    route = AppRoute.PUBLIC_HOME,
                    studentSession = null,
                    staffSession = null,
                    studentPortal = null,
                    erpSnapshot = null,
                    adminConsole = null,
                    previewRole = null,
                    voluntaryPasswordChangeOpen = false,
                    lastAttendanceResult = null,
                    attendancePopupResult = null,
                    nfcScanHistory = emptyList(),
                    notificationSheetOpen = false,
                    notificationItems = emptyList(),
                    unreadNotificationCount = 0,
                    notificationsHasMore = false,
                    notificationsError = null,
                    pendingDeepLinkRoute = null,
                    statusMessage = "Signed out.",
                    errorMessage = null,
                )
            }
        }
    }

    // ---- Mode A (NFC Reader) & Mode B (Virtual Student Card) ----

    fun openNfcReaderMode() {
        if (blockIfRolePreviewing()) return
        val current = _uiState.value.route
        val staff = _uiState.value.staffSession ?: return
        if (!Permissions.canAccessModule(staff.role, staff.approvalStatus, PortalModuleKey.ATTENDANCE)) {
            _uiState.update { it.copy(errorMessage = "Your role is not authorized for NFC Reader Mode.") }
            return
        }
        _uiState.update {
            it.copy(
                previousRouteBeforeNfc = if (current != AppRoute.NFC_READER && current != AppRoute.VIRTUAL_CARD) current else AppRoute.STAFF_PORTAL,
                route = AppRoute.NFC_READER,
                errorMessage = null,
                statusMessage = null,
            )
        }
        loadNfcReaderConfig()
    }

    fun openVirtualCardMode() {
        if (blockIfRolePreviewing()) return
        _uiState.update {
            it.copy(
                statusMessage = "Virtual ID card is currently disabled. Please tap a physical RFID/NFC card.",
                errorMessage = null,
            )
        }
    }

    fun dismissAttendancePopup() {
        _uiState.update { it.copy(attendancePopupResult = null) }
    }

    fun closeNfcSubScreen() {
        val fallback = _uiState.value.previousRouteBeforeNfc
        val target = when {
            fallback == AppRoute.STUDENT_PORTAL && _uiState.value.studentSession != null -> AppRoute.STUDENT_PORTAL
            fallback == AppRoute.STAFF_PORTAL && _uiState.value.staffSession != null -> AppRoute.STAFF_PORTAL
            _uiState.value.studentSession != null -> AppRoute.STUDENT_PORTAL
            _uiState.value.staffSession != null -> AppRoute.STAFF_PORTAL
            else -> AppRoute.PUBLIC_HOME
        }
        _uiState.update { it.copy(route = target, errorMessage = null) }
    }

    fun loadNfcReaderConfig() {
        val staff = _uiState.value.staffSession ?: return
        viewModelScope.launch {
            try {
                val token = maybeRefreshStaffToken(staff).idToken
                val cfg = repo.loadNfcReaderConfig(token)
                val pendingCount = attendanceProcessor.getPendingQueue().size
                _uiState.update { state ->
                    state.copy(
                        availableReaders = cfg.readers,
                        selectedReaderId = state.selectedReaderId.takeIf { id ->
                            cfg.readers.any { it.id == id && it.approved }
                        } ?: cfg.readers.firstOrNull { it.approved }?.id ?: cfg.defaultReaderId,
                        availableSessions = cfg.sessions,
                        selectedSessionId = state.selectedSessionId.takeIf { id ->
                            cfg.sessions.any { it.id == id }
                        } ?: cfg.sessions.firstOrNull()?.id.orEmpty(),
                        pendingOfflineTapsCount = pendingCount,
                        erpSnapshot = state.erpSnapshot?.copy(
                            readers = cfg.readers,
                            // Merge recent events into the snapshot instead
                            // of replacing its full attendance history with
                            // the reader-config subset.
                            attendance = if (cfg.recentEvents.isEmpty()) {
                                state.erpSnapshot.attendance
                            } else {
                                val recentById = cfg.recentEvents.associateBy { it.id }
                                val merged = state.erpSnapshot.attendance.map {
                                    recentById[it.id] ?: it
                                }
                                val knownIds = merged.map { it.id }.toSet()
                                merged + cfg.recentEvents.filterNot { it.id in knownIds }
                            },
                        ),
                    )
                }
            } catch (e: Exception) {
                val fallbackReaders = _uiState.value.erpSnapshot?.readers.orEmpty()
                _uiState.update { state ->
                    state.copy(
                        availableReaders = state.availableReaders.ifEmpty { fallbackReaders },
                        selectedReaderId = state.selectedReaderId.ifBlank {
                            fallbackReaders.firstOrNull { it.approved }?.id.orEmpty()
                        },
                        errorMessage = e.message ?: "Could not load reader configuration.",
                    )
                }
            }
        }
    }

    fun selectNfcReader(readerId: String) {
        _uiState.update { it.copy(selectedReaderId = readerId) }
    }

    fun selectNfcSession(sessionId: String) {
        _uiState.update { it.copy(selectedSessionId = sessionId) }
    }

    fun setOfflineQueueEnabled(enabled: Boolean) {
        _uiState.update { it.copy(offlineQueueEnabled = enabled) }
    }

    fun setSimulateOffline(enabled: Boolean) {
        _uiState.update {
            it.copy(
                simulateOffline = enabled,
                statusMessage = if (enabled) {
                    "Offline Queue Simulation enabled — taps will buffer locally until synced."
                } else {
                    "Live server attendance mode active."
                },
            )
        }
    }

    fun toggleVoiceAlerts() {
        val next = !_uiState.value.voiceAlertsEnabled
        container.voiceAnnouncer.setEnabled(next)
        _uiState.update { it.copy(voiceAlertsEnabled = next) }
    }

    fun testVoiceAlert() {
        val sampleName = _uiState.value.erpSnapshot?.students?.firstOrNull()?.name
            ?: _uiState.value.staffSession?.displayName
            ?: "Student"
        container.voiceAnnouncer.testVoice(sampleName)
    }

    private fun setBusy(key: String, busy: Boolean) {
        var becameIdle = false
        _uiState.update { current ->
            val next = if (busy) current.busyKeys + key else current.busyKeys - key
            becameIdle = !busy && current.busyKeys.isNotEmpty() && next.isEmpty()
            current.copy(busyKeys = next)
        }
        // Every busy key in this ViewModel is a mutation. When the last
        // one finishes (success, failure or 409 conflict), replace local
        // optimistic merges with the authoritative server snapshot right
        // away instead of waiting for the next poll.
        if (becameIdle) {
            scheduleAuthoritativeRefetch()
        }
    }

    fun processNfcCardRead(cardResult: CardReadResult) {
        if (blockIfRolePreviewing()) return
        val state = _uiState.value
        val staff = state.staffSession ?: return
        if (state.nfcProcessingTap) return
        val reader = state.availableReaders.find { it.id == state.selectedReaderId }
            ?: state.availableReaders.firstOrNull { it.approved }
            ?: state.erpSnapshot?.readers?.firstOrNull { it.approved }
            ?: state.availableReaders.firstOrNull()
            ?: state.erpSnapshot?.readers?.firstOrNull()
        val session = state.availableSessions.find { it.id == state.selectedSessionId }
            ?: state.availableSessions.firstOrNull()

        viewModelScope.launch {
            val scannedDisplay = cardResult.credential.ifBlank { cardResult.rawUidHex }
            _uiState.update {
                it.copy(
                    nfcProcessingTap = true,
                    lastScannedNfcCode = ApduProtocol.normalizeNfcIdentifier(scannedDisplay).ifBlank { scannedDisplay },
                    errorMessage = null,
                    statusMessage = null,
                )
            }
            val token = maybeRefreshStaffToken(staff).idToken
            val result = attendanceProcessor.processCardTap(
                idToken = token,
                cardResult = cardResult,
                reader = reader,
                session = session,
                offlineQueueEnabled = state.offlineQueueEnabled,
                simulateOffline = state.simulateOffline,
            )
            val pendingCount = attendanceProcessor.getPendingQueue().size
            _uiState.update { current ->
                val rawUidNorm = ApduProtocol.normalizeNfcIdentifier(scannedDisplay)
                val matchedStudent = current.erpSnapshot?.students?.firstOrNull { stu ->
                    (!result.studentId.isNullOrBlank() && stu.id == result.studentId) ||
                        (!result.studentLoginId.isNullOrBlank() && stu.loginId.equals(result.studentLoginId, ignoreCase = true)) ||
                        (rawUidNorm.length >= 4 && ApduProtocol.normalizeNfcIdentifier(stu.cardUid.orEmpty()) == rawUidNorm) ||
                        (rawUidNorm.length >= 4 && ApduProtocol.normalizeNfcIdentifier(stu.cardCode) == rawUidNorm)
                }
                val enrichedResult = result.copy(
                    studentId = result.studentId ?: matchedStudent?.id,
                    studentPhotoUrl = result.studentPhotoUrl ?: matchedStudent?.photoUrl,
                    studentName = result.studentName ?: matchedStudent?.name,
                    studentLoginId = result.studentLoginId ?: matchedStudent?.loginId,
                    className = result.className ?: matchedStudent?.let {
                        formatClassLabel(
                            it.className,
                            it.section,
                            current.erpSnapshot?.settings.areSectionsEnabled(),
                        )
                    },
                )
                val updatedSnapshot = if (enrichedResult.outcome == AttendanceOutcome.MARKED && current.erpSnapshot != null) {
                    val eventType = "tap_in"
                    val resolvedPersonId = matchedStudent?.id
                        ?: enrichedResult.studentId
                        ?: enrichedResult.studentLoginId.orEmpty()
                    val resolvedCardCode = matchedStudent?.cardCode?.ifBlank { rawUidNorm } ?: rawUidNorm.ifBlank { enrichedResult.credentialPreview }
                    val newEvent = AttendanceEvent(
                        id = enrichedResult.clientEventId.ifBlank { "evt_${enrichedResult.timestampMs}" },
                        schoolId = current.envConfig.schoolId,
                        cardCode = resolvedCardCode,
                        readerId = reader?.id.orEmpty(),
                        personId = resolvedPersonId,
                        personName = enrichedResult.studentName.orEmpty(),
                        personType = if (matchedStudent != null) "student" else "student",
                        eventType = eventType,
                        timestampMs = enrichedResult.timestampMs,
                        dateKey = enrichedResult.dateKey.orEmpty(),
                        offlineSynced = true,
                        credentialType = enrichedResult.credentialType,
                        technology = enrichedResult.technology,
                        sessionId = session?.id,
                        attendanceStatus = enrichedResult.attendanceStatus,
                    )
                    val existing = current.erpSnapshot.attendance
                    val alreadyListed = existing.any {
                        it.id == newEvent.id || (
                            newEvent.dateKey.isNotBlank() &&
                                it.dateKey == newEvent.dateKey &&
                                it.personId == newEvent.personId &&
                                it.personId.isNotBlank() &&
                                it.eventType == newEvent.eventType
                            )
                    }
                    val nextAttendance = if (alreadyListed) existing else listOf(newEvent) + existing
                    current.erpSnapshot.copy(attendance = nextAttendance)
                } else {
                    current.erpSnapshot
                }
                container.voiceAnnouncer.announce(enrichedResult)
                current.copy(
                    nfcProcessingTap = false,
                    lastAttendanceResult = enrichedResult,
                    attendancePopupResult = enrichedResult,
                    nfcScanHistory = (listOf(enrichedResult) + current.nfcScanHistory).take(50),
                    pendingOfflineTapsCount = pendingCount,
                    erpSnapshot = updatedSnapshot,
                )
            }
        }
    }

    fun syncPendingNfcQueue() {
        if (blockIfRolePreviewing()) return
        viewModelScope.launch {
            syncPendingNfcQueueInternal(silent = false)
        }
    }

    private suspend fun syncPendingNfcQueueInternal(silent: Boolean) {
        val state = _uiState.value
        val staff = state.staffSession ?: return
        if (state.isSyncingOffline) return
        _uiState.update { it.copy(isSyncingOffline = true, errorMessage = if (silent) it.errorMessage else null) }
        try {
            val token = maybeRefreshStaffToken(staff).idToken
            val (syncedCount, results) = attendanceProcessor.syncPendingQueue(token)
            val remaining = attendanceProcessor.getPendingQueue().size
            _uiState.update { current ->
                current.copy(
                    isSyncingOffline = false,
                    pendingOfflineTapsCount = remaining,
                    lastAttendanceResult = results.firstOrNull() ?: current.lastAttendanceResult,
                    nfcScanHistory = (results + current.nfcScanHistory).take(50),
                    statusMessage = when {
                        syncedCount == 0 && silent -> current.statusMessage
                        remaining > 0 -> "Synced $syncedCount tap(s). $remaining tap(s) remain queued for retry."
                        else -> "Synchronized $syncedCount offline tap event(s)."
                    },
                )
            }
            if (!silent || syncedCount > 0) {
                loadNfcReaderConfig()
            }
            if (syncedCount > 0) {
                scheduleAuthoritativeRefetch()
            }
        } catch (e: Exception) {
            _uiState.update {
                it.copy(
                    isSyncingOffline = false,
                    errorMessage = if (silent) it.errorMessage else (e.message ?: "Offline sync failed."),
                )
            }
        }
    }

    fun refreshVirtualCard() {
        val state = _uiState.value
        val bearerToken = state.studentSession?.token
            ?: state.staffSession?.idToken
            ?: return
        viewModelScope.launch {
            try {
                val token = if (state.staffSession != null && state.studentSession == null) {
                    maybeRefreshStaffToken(state.staffSession).idToken
                } else {
                    bearerToken
                }
                val card = repo.loadVirtualCard(token)
                VirtualCardStateHolder.configureCard(
                    isAuthenticated = true,
                    isRevoked = card.cardStatus.equals("revoked", ignoreCase = true),
                    isDevTestCard = card.isDevTestCard,
                    aidHex = card.aid,
                    credential = card.credential,
                    studentName = card.studentName,
                    className = card.className,
                    cardStatus = card.cardStatus,
                    autoEnable = card.enabled && !card.cardStatus.equals("revoked", ignoreCase = true),
                )
                _uiState.update { it.copy(statusMessage = card.message, errorMessage = null) }
            } catch (e: Exception) {
                VirtualCardStateHolder.setEnabled(false)
                _uiState.update { it.copy(errorMessage = e.message ?: "Could not load virtual card credential.") }
            }
        }
    }

    fun setVirtualCardEnabled(enabled: Boolean) {
        if (blockIfRolePreviewing()) return
        VirtualCardStateHolder.setEnabled(enabled)
    }

    // ---- Staff ERP Actions ----

    fun recordNfcTap(cardCode: String, eventType: String) {
        if (blockIfRolePreviewing()) return
        val code = cardCode.trim()
        if (code.isBlank()) return
        val looksRawUid = Regex("^[0-9A-Fa-f:\\-\\s]{8,}$").matches(code)
        val credType = if (looksRawUid) {
            com.successsarthi.app.nfc.models.CredentialTypes.RAW_UID
        } else {
            com.successsarthi.app.nfc.models.CredentialTypes.NDEF
        }
        processNfcCardRead(
            CardReadResult(
                technology = if (eventType.startsWith("quick")) "QUICK_TAP" else "MANUAL / DIAGNOSTIC ($eventType)",
                credentialType = credType,
                credential = code,
                success = true,
            )
        )
    }

    fun upsertReader(
        reader: CardReaderDevice,
        selectAfterSave: Boolean = false,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run {
            onResult(false)
            return
        }
        if (_uiState.value.isBusy("reader_save")) {
            onResult(false)
            return
        }
        viewModelScope.launch {
            setBusy("reader_save", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.upsertRecords(token, "readers", listOf(reader), CardReaderDevice.serializer())
                _uiState.update { current ->
                    val merged = (current.availableReaders.filterNot { it.id == reader.id } + reader)
                        .sortedBy { it.name.lowercase() }
                    val nextSelected = when {
                        selectAfterSave -> reader.id
                        current.selectedReaderId.isBlank() && reader.approved -> reader.id
                        else -> current.selectedReaderId
                    }
                    val updatedSnapshot = current.erpSnapshot?.let { snap ->
                        snap.copy(
                            readers = (snap.readers.filterNot { it.id == reader.id } + reader)
                                .sortedBy { it.name.lowercase() }
                        )
                    }
                    current.copy(
                        availableReaders = merged,
                        selectedReaderId = nextSelected,
                        erpSnapshot = updatedSnapshot,
                        statusMessage = "Reader \"${reader.name}\" saved (${if (reader.approved) "Approved" else "Blocked"}).",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to save reader.") }
                onResult(false)
            } finally {
                setBusy("reader_save", false)
            }
        }
    }

    fun toggleReaderApproval(reader: CardReaderDevice) {
        if (blockIfRolePreviewing()) return
        upsertReader(
            reader = reader.copy(approved = !reader.approved, lastSeen = "Updated from app"),
            selectAfterSave = !reader.approved,
        )
    }

    fun deleteReader(readerId: String, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run {
            onResult(false)
            return
        }
        val busyKey = "reader_del_$readerId"
        if (_uiState.value.isBusy(busyKey)) {
            onResult(false)
            return
        }
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.deleteRecord(token, "readers", readerId)
                _uiState.update { current ->
                    val remaining = current.availableReaders.filterNot { it.id == readerId }
                    val nextSelected = if (current.selectedReaderId == readerId) {
                        remaining.firstOrNull { it.approved }?.id ?: remaining.firstOrNull()?.id.orEmpty()
                    } else {
                        current.selectedReaderId
                    }
                    val updatedSnapshot = current.erpSnapshot?.let { snap ->
                        snap.copy(readers = snap.readers.filterNot { it.id == readerId })
                    }
                    current.copy(
                        availableReaders = remaining,
                        selectedReaderId = nextSelected,
                        erpSnapshot = updatedSnapshot,
                        statusMessage = "Reader removed.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to remove reader.") }
                onResult(false)
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    fun registerCurrentPhoneAsReader(
        context: Context,
        customName: String? = null,
        gate: String = "Main Gate",
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val rawAndroidId = runCatching {
            Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
        }.getOrNull().orEmpty().replace(Regex("[^A-Za-z0-9]"), "").uppercase()
        val shortCode = rawAndroidId.takeLast(6).ifBlank {
            (System.currentTimeMillis() % 1_000_000L).toString().padStart(6, '0')
        }
        val deviceCode = "PHN-$shortCode"
        val modelLabel = listOfNotNull(
            Build.MANUFACTURER?.trim()?.takeIf { it.isNotBlank() }?.replaceFirstChar { it.uppercase() },
            Build.MODEL?.trim()?.takeIf { it.isNotBlank() },
        ).joinToString(" ").ifBlank { "Android Phone" }
        val existing = _uiState.value.availableReaders.find {
            it.deviceCode.equals(deviceCode, ignoreCase = true)
        } ?: _uiState.value.erpSnapshot?.readers?.find {
            it.deviceCode.equals(deviceCode, ignoreCase = true)
        }
        val reader = CardReaderDevice(
            id = existing?.id?.ifBlank { "rdr-phone-${shortCode.lowercase()}" } ?: "rdr-phone-${shortCode.lowercase()}",
            name = customName?.trim()?.takeIf { it.isNotBlank() } ?: existing?.name?.ifBlank { "$modelLabel (Phone)" } ?: "$modelLabel (Phone)",
            deviceCode = deviceCode,
            gate = gate.trim().ifBlank { existing?.gate?.ifBlank { "Main Gate" } ?: "Main Gate" },
            kind = "android-phone",
            approved = true,
            lastSeen = "Active on app",
        )
        upsertReader(reader = reader, selectAfterSave = true) { ok ->
            if (ok) {
                _uiState.update { it.copy(attendancePopupResult = null) }
            }
            onResult(ok)
        }
    }

    fun recordManualAttendanceCorrection(
        student: StudentRecord,
        reason: String,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run {
            onResult(false)
            return
        }
        val cleanReason = reason.trim()
        if (cleanReason.length < 5) {
            _uiState.update {
                it.copy(errorMessage = "Manual corrections require a clear reason (min 5 characters).")
            }
            onResult(false)
            return
        }
        if (_uiState.value.isBusy("manual_attendance")) {
            onResult(false)
            return
        }
        viewModelScope.launch {
            setBusy("manual_attendance", true)
            try {
                val nowMs = System.currentTimeMillis()
                val istFormat = SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).apply {
                    timeZone = java.util.TimeZone.getTimeZone("Asia/Kolkata")
                }
                val dateKey = istFormat.format(Date(nowMs))
                val alreadyMarkedManual = _uiState.value.erpSnapshot?.attendance.orEmpty().any { event ->
                    event.personId == student.id && event.dateKey == dateKey &&
                        event.eventType in setOf("tap_in", "manual_correction", "tap_out")
                }
                if (alreadyMarkedManual) {
                    _uiState.update {
                        it.copy(
                            statusMessage = "${student.name} is already marked present today. No duplicate correction was created.",
                            errorMessage = null,
                        )
                    }
                    onResult(false)
                    return@launch
                }
                val evt = AttendanceEvent(
                    id = "att-man-$nowMs",
                    schoolId = _uiState.value.envConfig.schoolId,
                    cardCode = student.cardUid?.takeIf { it.isNotBlank() } ?: student.cardCode.ifBlank { "MANUAL" },
                    readerId = "admin-override",
                    personId = student.id,
                    personName = student.name,
                    personType = "student",
                    eventType = "manual_correction",
                    timestampMs = nowMs,
                    dateKey = dateKey,
                    reason = cleanReason,
                    offlineSynced = true,
                    attendanceStatus = "PRESENT",
                )
                val token = maybeRefreshStaffToken(session).idToken
                repo.upsertRecords(token, "attendance", listOf(evt), AttendanceEvent.serializer())
                _uiState.update { current ->
                    val updatedSnapshot = current.erpSnapshot?.let { snap ->
                        snap.copy(attendance = listOf(evt) + snap.attendance.filterNot { it.id == evt.id })
                    }
                    current.copy(
                        erpSnapshot = updatedSnapshot,
                        statusMessage = "Manual correction recorded for ${student.name} on $dateKey.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to record manual correction.") }
                onResult(false)
            } finally {
                setBusy("manual_attendance", false)
            }
        }
    }

    fun updateAdmissionStatus(admission: AdmissionRecord, newStatus: String) {
        if (blockIfRolePreviewing()) return
        val session = _uiState.value.staffSession ?: return
        val snapshot = _uiState.value.erpSnapshot ?: return
        val busyKey = "admission_${admission.id}"
        if (_uiState.value.isBusy(busyKey)) return
        val updated = admission.copy(status = newStatus)
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                repo.upsertRecords(session.idToken, "admissions", listOf(updated), AdmissionRecord.serializer())
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(
                            admissions = currentSnapshot.admissions.map { a -> if (a.id == updated.id) updated else a }
                        ),
                        statusMessage = "${admission.applicantName} marked $newStatus.",
                        errorMessage = null,
                    )
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to update admission.") }
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    fun addStudent(
        name: String,
        className: String,
        section: String,
        guardianName: String,
        guardianPhone: String,
        cardCode: String = "",
        cardUid: String = "",
        cardStatus: String = "active",
        photoUrl: String? = null,
        parentalConsent: Boolean = false,
        enrollmentType: String = "school",
        customStudentId: String = "",
        customRollNo: String = "",
        dateOfBirth: String = "",
        address: String = "",
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        addStudentWithPhotoKey(
            name = name,
            className = className,
            section = section,
            guardianName = guardianName,
            guardianPhone = guardianPhone,
            cardCode = cardCode,
            cardUid = cardUid,
            cardStatus = cardStatus,
            photoUrl = photoUrl,
            photoR2Key = null,
            parentalConsent = parentalConsent,
            enrollmentType = enrollmentType,
            customStudentId = customStudentId,
            customRollNo = customRollNo,
            dateOfBirth = dateOfBirth,
            address = address,
            onResult = onResult,
        )
    }

    fun addStudentWithPhotoKey(
        name: String,
        className: String,
        section: String,
        guardianName: String,
        guardianPhone: String,
        cardCode: String = "",
        cardUid: String = "",
        cardStatus: String = "active",
        photoUrl: String? = null,
        photoR2Key: String? = null,
        parentalConsent: Boolean = false,
        enrollmentType: String = "school",
        customStudentId: String = "",
        customRollNo: String = "",
        dateOfBirth: String = "",
        address: String = "",
        admissionType: String = "new",
        joiningDate: String = "",
        pendingFromMonth: String = "",
        monthlyFeeRupees: String = "",
        openingBalancePaise: Long = 0L,
        guardianPhones: List<String> = emptyList(),
        guardianEmail: String = "",
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("student_save")) { onResult(false); return }
        val mergedPhones = normalizeGuardianPhones(guardianPhone, guardianPhones)
        val primaryPhone = mergedPhones.firstOrNull().orEmpty()
        if (name.isBlank() || guardianName.isBlank() || primaryPhone.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Enter student name, guardian name, and at least one phone.") }
            onResult(false)
            return
        }
        val cleanedAdmissionType = if (admissionType.equals("old", ignoreCase = true)) "old" else "new"
        val cleanedJoiningDate = joiningDate.trim().ifBlank { todayIsoDateLocal() }
        val cleanedPendingFrom = pendingFromMonth.trim().ifBlank {
            if (cleanedAdmissionType == "old") cleanedJoiningDate.take(7) else ""
        }
        val cleanedOpeningPaise = openingBalancePaise.coerceAtLeast(0L)
        val cleanedMonthlyPaise = rupeesTextToPaise(monthlyFeeRupees) ?: 0L
        val cleanedEmail = guardianEmail.trim().ifBlank { null }
        val cleanedCustomId = customStudentId.trim()
        if (cleanedCustomId.isNotBlank()) {
            val dupLogin = snapshot.students.firstOrNull {
                it.loginId.equals(cleanedCustomId, ignoreCase = true)
            }
            if (dupLogin != null) {
                _uiState.update {
                    it.copy(errorMessage = "Student ID \"$cleanedCustomId\" is already assigned to ${dupLogin.name}.")
                }
                onResult(false)
                return
            }
        }
        val normalizedUid = ApduProtocol.normalizeNfcIdentifier(cardUid)
        if (normalizedUid.isNotBlank()) {
            val dupStudent = snapshot.students.firstOrNull {
                ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalizedUid
            }
            val dupStaff = snapshot.staff.firstOrNull {
                ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalizedUid
            }
            if (dupStudent != null || dupStaff != null) {
                val owner = dupStudent?.name ?: dupStaff?.name ?: "another user"
                _uiState.update { it.copy(errorMessage = "NFC UID $normalizedUid is already mapped to $owner.") }
                onResult(false)
                return
            }
        }
        val resolvedStream = if (snapshot.settings.hasCoaching == true && enrollmentType.equals("coaching", ignoreCase = true)) {
            "coaching"
        } else {
            "school"
        }
        viewModelScope.launch {
            setBusy("student_save", true)
            try {
                val allocated = if (cleanedCustomId.isNotBlank()) null else repo.allocateNextStudentId(
                    idToken = session.idToken,
                    currentSettings = snapshot.settings,
                    enrollmentType = resolvedStream,
                )
                val studentId = cleanedCustomId.ifBlank {
                    allocated?.studentId?.ifBlank { null } ?: "SS-${System.currentTimeMillis() % 10000}"
                }
                val cleanedCardCode = cardCode.trim().ifBlank { "NFC-${System.currentTimeMillis() % 100000}" }
                val resolvedRollNo = customRollNo.trim().ifBlank { "${snapshot.students.size + 1}" }
                val student = StudentRecord(
                    id = newRecordId("stu"),
                    schoolId = _uiState.value.envConfig.schoolId,
                    loginId = studentId,
                    name = name.trim(),
                    className = className.trim().ifBlank { "Grade 1" },
                    section = if (snapshot.settings.areSectionsEnabled()) section.trim().ifBlank { "A" } else "",
                    rollNo = resolvedRollNo,
                    enrollmentType = resolvedStream,
                    dateOfBirth = dateOfBirth.trim().ifBlank { null },
                    address = address.trim().ifBlank { null },
                    cardCode = cleanedCardCode,
                    cardUid = normalizedUid.ifBlank { null },
                    cardStatus = cardStatus.ifBlank { "active" },
                    photoUrl = photoUrl?.takeIf { it.isNotBlank() },
                    photoR2Key = photoR2Key?.takeIf { it.isNotBlank() },
                    guardianName = guardianName.trim(),
                    guardianPhone = primaryPhone,
                    guardianPhones = mergedPhones,
                    guardianEmail = cleanedEmail,
                    admissionType = cleanedAdmissionType,
                    joiningDate = cleanedJoiningDate.ifBlank { null },
                    pendingFromMonth = cleanedPendingFrom.ifBlank { null },
                    openingBalancePaise = cleanedOpeningPaise,
                    feeDue = cleanedOpeningPaise / 100.0,
                    parentalConsent = parentalConsent,
                    status = "active",
                    attendancePct = 100.0,
                    mustChangePassword = true,
                )
                repo.upsertRecords(session.idToken, "students", listOf(student), StudentRecord.serializer())
                var feeEnrollWarning: String? = null
                if (cleanedMonthlyPaise > 0L || cleanedOpeningPaise > 0L) {
                    try {
                        repo.enrollStudentFee(
                            idToken = session.idToken,
                            request = AdminEnrollFeeRequest(
                                schoolId = _uiState.value.envConfig.schoolId,
                                studentId = student.id,
                                className = student.className,
                                section = student.section.ifBlank { null },
                                enrollmentDate = cleanedJoiningDate,
                                monthlyFeePaise = cleanedMonthlyPaise,
                                admissionType = cleanedAdmissionType,
                                joiningDate = cleanedJoiningDate,
                                pendingFromMonth = cleanedPendingFrom.ifBlank { currentMonthIso() },
                                openingBalancePaise = cleanedOpeningPaise,
                            ),
                        )
                    } catch (e: kotlinx.coroutines.CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        feeEnrollWarning = e.message?.takeIf { it.isNotBlank() } ?: "fee plan enrollment failed"
                    }
                }
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val nextSettings = if (allocated != null) {
                        if (resolvedStream == "coaching") {
                            currentSnapshot.settings.copy(coachingIdNextSeq = allocated.nextSeq)
                        } else {
                            currentSnapshot.settings.copy(studentIdNextSeq = allocated.nextSeq)
                        }
                    } else {
                        currentSnapshot.settings
                    }
                    val baseStatus = "Student added (${if (resolvedStream == "coaching") "Coaching" else "School"}) with ID $studentId · Roll #$resolvedRollNo (default password: password)."
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(
                            students = listOf(student) + currentSnapshot.students,
                            settings = nextSettings,
                        ),
                        statusMessage = if (feeEnrollWarning == null) {
                            baseStatus
                        } else {
                            "$baseStatus Note: $feeEnrollWarning — enroll from Billing if needed."
                        },
                        errorMessage = null,
                    )
                }
                container.nfcReaderManager.resetDebounce()
                onResult(true)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to add student.") }
                onResult(false)
            } finally {
                setBusy("student_save", false)
            }
        }
    }

    fun updateStudent(student: StudentRecord, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("student_save")) { onResult(false); return }
        val trimmedLogin = student.loginId.trim()
        if (trimmedLogin.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Student ID cannot be empty.") }
            onResult(false)
            return
        }
        val dupLogin = snapshot.students.firstOrNull {
            it.id != student.id && it.loginId.equals(trimmedLogin, ignoreCase = true)
        }
        if (dupLogin != null) {
            _uiState.update {
                it.copy(errorMessage = "Student ID \"$trimmedLogin\" is already assigned to ${dupLogin.name}.")
            }
            onResult(false)
            return
        }
        val normalizedUid = ApduProtocol.normalizeNfcIdentifier(student.cardUid)
        if (normalizedUid.isNotBlank()) {
            val dupStudent = snapshot.students.firstOrNull {
                it.id != student.id && ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalizedUid
            }
            val dupStaff = snapshot.staff.firstOrNull {
                ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalizedUid
            }
            if (dupStudent != null || dupStaff != null) {
                val owner = dupStudent?.name ?: dupStaff?.name ?: "another user"
                _uiState.update { it.copy(errorMessage = "NFC UID $normalizedUid is already mapped to $owner.") }
                onResult(false)
                return
            }
        }
        val mergedPhones = normalizeGuardianPhones(student.guardianPhone, student.guardianPhones)
        val primaryPhone = mergedPhones.firstOrNull() ?: student.guardianPhone.trim()
        val cleanedAdmissionType = if (student.admissionType.equals("old", ignoreCase = true)) "old" else "new"
        val cleaned = student.copy(
            loginId = trimmedLogin,
            rollNo = student.rollNo.trim(),
            enrollmentType = if (student.enrollmentType.equals("coaching", ignoreCase = true)) "coaching" else "school",
            dateOfBirth = student.dateOfBirth?.trim()?.ifBlank { null },
            address = student.address?.trim()?.ifBlank { null },
            cardUid = normalizedUid.ifBlank { null },
            admissionType = cleanedAdmissionType,
            joiningDate = student.joiningDate?.trim()?.ifBlank { null },
            pendingFromMonth = student.pendingFromMonth?.trim()?.ifBlank { null },
            openingBalancePaise = student.openingBalancePaise.coerceAtLeast(0L),
            guardianPhone = primaryPhone,
            guardianPhones = mergedPhones,
            guardianEmail = student.guardianEmail?.trim()?.ifBlank { null },
        )
        viewModelScope.launch {
            setBusy("student_save", true)
            try {
                repo.upsertRecords(session.idToken, "students", listOf(cleaned), StudentRecord.serializer())
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(
                            students = currentSnapshot.students.map { s -> if (s.id == cleaned.id) cleaned else s }
                        ),
                        statusMessage = "Updated ${cleaned.name}. Tap their RFID/NFC card anytime to mark attendance.",
                        errorMessage = null,
                    )
                }
                container.nfcReaderManager.resetDebounce()
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to update student.") }
                onResult(false)
            } finally {
                setBusy("student_save", false)
            }
        }
    }

    fun saveSchoolClass(schoolClass: SchoolClass, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("class_save")) { onResult(false); return }
        val sectionsEnabled = snapshot.settings.areSectionsEnabled()
        if (schoolClass.name.isBlank() || (sectionsEnabled && schoolClass.section.isBlank())) {
            _uiState.update {
                it.copy(
                    errorMessage = if (sectionsEnabled) "Class name and section are required." else "Class name is required."
                )
            }
            onResult(false)
            return
        }
        val record = schoolClass.copy(
            id = schoolClass.id.ifBlank { newRecordId("cls") },
            schoolId = _uiState.value.envConfig.schoolId,
            section = if (sectionsEnabled) schoolClass.section.trim() else schoolClass.section.trim(),
        )
        viewModelScope.launch {
            setBusy("class_save", true)
            try {
                repo.upsertRecords(session.idToken, "classes", listOf(record), SchoolClass.serializer())
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val updatedList = if (currentSnapshot.classes.any { c -> c.id == record.id }) {
                        currentSnapshot.classes.map { c -> if (c.id == record.id) record else c }
                    } else {
                        listOf(record) + currentSnapshot.classes
                    }
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(classes = updatedList),
                        statusMessage = "Saved class ${com.successsarthi.app.data.model.formatClassLabel(record.name, record.section, sectionsEnabled)}.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to save class.") }
                onResult(false)
            } finally {
                setBusy("class_save", false)
            }
        }
    }

    fun saveStaffMember(staff: StaffRecord, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("staff_save")) { onResult(false); return }
        if (staff.name.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Staff name is required.") }
            onResult(false)
            return
        }
        val normalizedUid = ApduProtocol.normalizeNfcIdentifier(staff.cardUid)
        if (normalizedUid.isNotBlank()) {
            val dupStudent = snapshot.students.firstOrNull {
                ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalizedUid
            }
            val dupStaff = snapshot.staff.firstOrNull {
                it.id != staff.id && ApduProtocol.normalizeNfcIdentifier(it.cardUid) == normalizedUid
            }
            if (dupStudent != null || dupStaff != null) {
                val owner = dupStudent?.name ?: dupStaff?.name ?: "another user"
                _uiState.update { it.copy(errorMessage = "NFC UID $normalizedUid is already mapped to $owner.") }
                onResult(false)
                return
            }
        }
        val record = staff.copy(
            id = staff.id.ifBlank { newRecordId("stf") },
            schoolId = _uiState.value.envConfig.schoolId,
            loginId = staff.loginId.ifBlank { "EMP-${System.currentTimeMillis() % 10000}" },
            cardUid = normalizedUid.ifBlank { null },
        )
        viewModelScope.launch {
            setBusy("staff_save", true)
            try {
                repo.upsertRecords(session.idToken, "staff", listOf(record), StaffRecord.serializer())
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val updatedList = if (currentSnapshot.staff.any { s -> s.id == record.id }) {
                        currentSnapshot.staff.map { s -> if (s.id == record.id) record else s }
                    } else {
                        listOf(record) + currentSnapshot.staff
                    }
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(staff = updatedList),
                        statusMessage = "Saved staff member ${record.name}.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to save staff member.") }
                onResult(false)
            } finally {
                setBusy("staff_save", false)
            }
        }
    }

    fun submitExamMarks(request: SubmitMarksRequest, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("marks_submit")) return
        if (request.entries.isEmpty()) {
            _uiState.update { it.copy(errorMessage = "Enter at least one student mark.") }
            onResult(false)
            return
        }
        viewModelScope.launch {
            setBusy("marks_submit", true)
            try {
                val resp = repo.submitExamMarks(session.idToken, request)
                val updatedMap = resp.updatedStudents.associateBy { it.id }
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val mergedStudents = if (updatedMap.isNotEmpty()) {
                        currentSnapshot.students.map { s -> updatedMap[s.id] ?: s }
                    } else {
                        currentSnapshot.students
                    }
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(
                            students = mergedStudents,
                            notices = resp.createdNotices + currentSnapshot.notices,
                            audit_logs = listOfNotNull(resp.auditEntry) + currentSnapshot.audit_logs,
                        ),
                        statusMessage = "Submitted ${resp.updatedCount} mark(s) for ${request.subject} (${request.examName}). Notified ${resp.notifiedCount} student(s).",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to submit marks.") }
                onResult(false)
            } finally {
                setBusy("marks_submit", false)
            }
        }
    }

    fun upsertContentItem(item: PublicContentItem, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        // Gallery photos are image-only: no title required when media exists.
        // Do not drop saves while another CMS save is in flight; batch gallery
        // uploads save one record per photo.
        if (item.title.isBlank() && !(item.section == "gallery" && item.mediaUrl.isNotBlank())) {
            _uiState.update { it.copy(errorMessage = "Content title is required.") }
            onResult(false)
            return
        }
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val galleryKey = item.r2Key?.takeIf { it.isNotBlank() } ?: item.mediaUrl.takeIf { it.isNotBlank() }
        val record = item.copy(
            id = item.id.ifBlank {
                if (item.section == "gallery" && galleryKey != null) {
                    val digest = java.security.MessageDigest.getInstance("SHA-256")
                        .digest(galleryKey.toByteArray(Charsets.UTF_8))
                    "cms_gallery_" + digest.joinToString("") { "%02x".format(it) }.take(24)
                } else {
                    newRecordId("cms")
                }
            },
            schoolId = _uiState.value.envConfig.schoolId,
            updatedAt = today,
        )
        viewModelScope.launch {
            setBusy("cms_save", true)
            try {
                repo.upsertRecords(session.idToken, "content", listOf(record), PublicContentItem.serializer())
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val updated = if (currentSnapshot.content.any { c -> c.id == record.id }) {
                        currentSnapshot.content.map { c -> if (c.id == record.id) record else c }
                    } else {
                        listOf(record) + currentSnapshot.content
                    }
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(content = updated),
                        publicContent = updated,
                        statusMessage = if (record.title.isBlank()) "Saved gallery photo." else "Saved website item '${record.title}'.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to save website content.") }
                onResult(false)
            } finally {
                setBusy("cms_save", false)
            }
        }
    }

    fun deleteContentItem(id: String, onComplete: ((Boolean) -> Unit)? = null) {
        if (blockIfRolePreviewing()) { onComplete?.invoke(false); return }
        val session = _uiState.value.staffSession ?: run {
            onComplete?.invoke(false)
            return
        }
        val snapshot = _uiState.value.erpSnapshot ?: run {
            onComplete?.invoke(false)
            return
        }
        val busyKey = "cms_del_$id"
        if (_uiState.value.isBusy(busyKey)) return
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                repo.deleteRecord(session.idToken, "content", id)
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val updated = currentSnapshot.content.filterNot { c -> c.id == id }
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(content = updated),
                        publicContent = updated,
                        statusMessage = "Removed website content item.",
                        errorMessage = null,
                    )
                }
                onComplete?.invoke(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to delete content item.") }
                onComplete?.invoke(false)
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    /**
     * Shared ERP collection delete helper with optimistic UI removal and rollback on failure.
     * Immediately removes the item locally for snappy UX, verifies deletion on the server,
     * shows success confirmation ONLY after server confirms, and re-inserts
     * only the deleted record into the current snapshot on error.
     */
    fun deleteCollectionRecord(
        collection: String,
        id: String,
        label: String,
        onComplete: ((Boolean, String?) -> Unit)? = null,
    ) {
        if (blockIfRolePreviewing()) { onComplete?.invoke(false, ROLE_PREVIEW_READ_ONLY_MESSAGE); return }
        val session = _uiState.value.staffSession ?: run {
            val msg = "Sign in required to delete $label."
            _uiState.update { it.copy(errorMessage = msg) }
            onComplete?.invoke(false, msg)
            return
        }
        val busyKey = "${collection}_del_$id"
        if (_uiState.value.isBusy(busyKey)) return

        val previousSnapshot = _uiState.value.erpSnapshot
        if (previousSnapshot != null) {
            val optimisticSnapshot = when (collection) {
                "students" -> previousSnapshot.copy(students = previousSnapshot.students.filterNot { it.id == id })
                "admissions" -> previousSnapshot.copy(admissions = previousSnapshot.admissions.filterNot { it.id == id })
                "classes" -> previousSnapshot.copy(classes = previousSnapshot.classes.filterNot { it.id == id })
                "staff" -> previousSnapshot.copy(staff = previousSnapshot.staff.filterNot { it.id == id })
                "inventory" -> previousSnapshot.copy(
                    inventory = previousSnapshot.inventory.filterNot { it.id == id || it.sku == id },
                )
                "holidays" -> previousSnapshot.copy(holidays = previousSnapshot.holidays.filterNot { it.id == id })
                "bills" -> previousSnapshot.copy(bills = previousSnapshot.bills.filterNot { it.id == id })
                "notices" -> previousSnapshot.copy(notices = previousSnapshot.notices.filterNot { it.id == id })
                "academics" -> previousSnapshot.copy(academics = previousSnapshot.academics.filterNot { it.id == id })
                "content" -> previousSnapshot.copy(content = previousSnapshot.content.filterNot { it.id == id })
                else -> previousSnapshot
            }
            _uiState.update {
                it.copy(
                    erpSnapshot = optimisticSnapshot,
                    errorMessage = null,
                )
            }
        }

        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.deleteRecord(token, collection, id)
                _uiState.update { current ->
                    if (current.staffSession?.userId != session.userId) current
                    else current.copy(
                        statusMessage = "Deleted $label.",
                        errorMessage = null,
                    )
                }
                onComplete?.invoke(true, null)
            } catch (e: Exception) {
                val msg = e.message ?: "Failed to delete $label."
                _uiState.update { current ->
                    if (current.staffSession?.userId != session.userId) {
                        current
                    } else {
                        // Re-insert only the deleted record into the
                        // *current* snapshot. Restoring the whole previous
                        // snapshot would erase other users' changes that
                        // arrived (poll/push) while the delete was in flight.
                        val cur = current.erpSnapshot
                        val prev = previousSnapshot
                        val restored = if (cur == null || prev == null) {
                            cur ?: prev
                        } else {
                            when (collection) {
                                "students" -> cur.copy(
                                    students = if (cur.students.any { it.id == id }) cur.students
                                    else cur.students + prev.students.filter { it.id == id },
                                )
                                "admissions" -> cur.copy(
                                    admissions = if (cur.admissions.any { it.id == id }) cur.admissions
                                    else cur.admissions + prev.admissions.filter { it.id == id },
                                )
                                "classes" -> cur.copy(
                                    classes = if (cur.classes.any { it.id == id }) cur.classes
                                    else cur.classes + prev.classes.filter { it.id == id },
                                )
                                "staff" -> cur.copy(
                                    staff = if (cur.staff.any { it.id == id }) cur.staff
                                    else cur.staff + prev.staff.filter { it.id == id },
                                )
                                "inventory" -> cur.copy(
                                    inventory = if (cur.inventory.any { it.id == id || it.sku == id }) cur.inventory
                                    else cur.inventory + prev.inventory.filter { it.id == id || it.sku == id },
                                )
                                "holidays" -> cur.copy(
                                    holidays = if (cur.holidays.any { it.id == id }) cur.holidays
                                    else cur.holidays + prev.holidays.filter { it.id == id },
                                )
                                "bills" -> cur.copy(
                                    bills = if (cur.bills.any { it.id == id }) cur.bills
                                    else cur.bills + prev.bills.filter { it.id == id },
                                )
                                "notices" -> cur.copy(
                                    notices = if (cur.notices.any { it.id == id }) cur.notices
                                    else cur.notices + prev.notices.filter { it.id == id },
                                )
                                "academics" -> cur.copy(
                                    academics = if (cur.academics.any { it.id == id }) cur.academics
                                    else cur.academics + prev.academics.filter { it.id == id },
                                )
                                "content" -> cur.copy(
                                    content = if (cur.content.any { it.id == id }) cur.content
                                    else cur.content + prev.content.filter { it.id == id },
                                )
                                else -> cur
                            }
                        }
                        current.copy(
                            erpSnapshot = restored,
                            errorMessage = msg,
                        )
                    }
                }
                onComplete?.invoke(false, msg)
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    fun resetStudentPassword(student: StudentRecord) {
        if (blockIfRolePreviewing()) return
        val session = _uiState.value.staffSession ?: return
        val busyKey = "reset_pw_${student.id}"
        if (_uiState.value.isBusy(busyKey)) return
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                val defaultPw = repo.resetStudentPassword(session.idToken, student.id, student.loginId)
                _uiState.update {
                    it.copy(
                        statusMessage = "Reset ${student.loginId} password to '$defaultPw'. Must change on next login.",
                        errorMessage = null,
                    )
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Could not reset password.") }
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    /**
     * Billing-counter create with the same side effects as web
     * (App.tsx handleCreateBill): a paid bill reduces the student's feeDue by
     * the non-inventory (tuition) line total, and sold inventory SKUs reduce
     * stock only when the Website Builder inventory toggle is on. The bill id
     * is derived from the caller-supplied idempotency key so a retry of the
     * same form submission upserts the same bill instead of duplicating it;
     * side effects are skipped when that bill already exists in the snapshot.
     */
    fun createCounterBill(
        student: StudentRecord,
        items: List<BillLineItem>,
        discount: Double,
        lateFee: Double,
        paymentMode: String,
        status: String,
        manualReference: String,
        idempotencyKey: String,
        onResult: (FeeBill?) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(null); return }
        val session = _uiState.value.staffSession ?: run { onResult(null); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(null); return }
        if (_uiState.value.isBusy("bill_save")) { onResult(null); return }
        val cleanItems = items.filter { it.label.isNotBlank() && it.qty > 0 && it.price >= 0.0 }
        val cleanDiscount = discount.coerceAtLeast(0.0)
        val cleanLateFee = lateFee.coerceAtLeast(0.0)
        val cleanStatus = status.trim().lowercase(Locale.US).takeIf { it == "paid" || it == "pending" } ?: "paid"
        val cleanMode = paymentMode.trim().lowercase(Locale.US)
            .takeIf { it in setOf("upi", "cash", "razorpay", "cashfree", "cheque") } ?: "upi"
        val inventoryEnabled = snapshot.settings.websiteConfig?.inventoryEnabled == true
        val effectiveItems = if (inventoryEnabled) cleanItems else cleanItems.filter { it.sku.isNullOrBlank() }
        val subtotal = effectiveItems.sumOf { it.price * it.qty }
        if (effectiveItems.isEmpty() || subtotal <= 0.0) {
            _uiState.update { it.copy(errorMessage = "Add at least one bill item with a valid amount.") }
            onResult(null)
            return
        }
        if (effectiveItems.isEmpty()) {
            _uiState.update { it.copy(errorMessage = "Inventory is off in Website Builder, so store items cannot be sold.") }
            onResult(null)
            return
        }
        val total = (subtotal - cleanDiscount + cleanLateFee).coerceAtLeast(0.0)
        val billId = "bill_" + idempotencyKey.trim().ifBlank { newRecordId("bill") }
            .replace(Regex("[^A-Za-z0-9_-]"), "_").take(80)
        snapshot.bills.firstOrNull { it.id == billId }?.let { existing ->
            _uiState.update { it.copy(statusMessage = "Receipt ${existing.billNumber} already saved.", errorMessage = null) }
            onResult(existing)
            return
        }
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val billNumber = "SS-2026-" + System.currentTimeMillis().toString(36).uppercase(Locale.US) +
            "-" + (1000..9999).random().toString()
        val reference = manualReference.trim().take(80)
        val gatewayEventId = when {
            cleanStatus != "paid" -> null
            reference.isNotBlank() -> "manual_ref_${cleanMode}_${billNumber}_$reference"
            cleanMode == "razorpay" || cleanMode == "cashfree" -> "manual_ref_${cleanMode}_$billNumber"
            else -> null
        }
        val bill = FeeBill(
            id = billId,
            schoolId = _uiState.value.envConfig.schoolId,
            billNumber = billNumber,
            studentId = student.id,
            studentName = student.name,
            className = formatClassLabel(
                student.className,
                student.section,
                snapshot.settings.areSectionsEnabled(),
            ),
            items = effectiveItems,
            subtotal = subtotal,
            discount = cleanDiscount,
            lateFee = cleanLateFee,
            total = total,
            paymentMode = cleanMode,
            status = cleanStatus,
            gatewayEventId = gatewayEventId,
            dateKey = today,
            createdAt = today,
        )
        viewModelScope.launch {
            setBusy("bill_save", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.upsertRecords(token, "bills", listOf(bill), FeeBill.serializer())
                applyBillSideEffects(token, snapshot, bill, direction = +1, adjustStock = true, adjustFee = true)
                _uiState.update { current ->
                    val currentSnapshot = current.erpSnapshot ?: snapshot
                    current.copy(
                        erpSnapshot = currentSnapshot.copy(
                            bills = listOf(bill) + currentSnapshot.bills.filterNot { it.id == bill.id },
                            students = adjustStudentFeeDue(currentSnapshot.students, bill, +1),
                            inventory = adjustInventoryStock(currentSnapshot, bill, +1),
                        ),
                        statusMessage = "Saved receipt ${bill.billNumber} (${bill.status}).",
                        errorMessage = null,
                    )
                }
                onResult(bill)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to save bill.") }
                onResult(null)
            } finally {
                setBusy("bill_save", false)
            }
        }
    }

    private fun adjustStudentFeeDue(students: List<StudentRecord>, bill: FeeBill, direction: Int): List<StudentRecord> {
        if (bill.status != "paid" && direction > 0) return students
        val tuitionTotal = bill.items.filter { it.sku.isNullOrBlank() }.sumOf { it.price * it.qty }
        if (tuitionTotal <= 0.0) return students
        return students.map { student ->
            if (student.id != bill.studentId) student
            else student.copy(feeDue = (student.feeDue - direction * tuitionTotal).coerceAtLeast(0.0))
        }
    }

    private fun adjustInventoryStock(snapshot: ErpSnapshot, bill: FeeBill, direction: Int): List<InventoryItem> {
        if (snapshot.settings.websiteConfig?.inventoryEnabled != true) return snapshot.inventory
        val soldBySku = bill.items.filter { !it.sku.isNullOrBlank() }
            .groupBy { it.sku!!.trim() }
            .mapValues { (_, lines) -> lines.sumOf { it.qty } }
        if (soldBySku.isEmpty()) return snapshot.inventory
        return snapshot.inventory.map { item ->
            val qty = soldBySku[item.sku] ?: return@map item
            item.copy(stock = (item.stock - direction * qty).coerceAtLeast(0))
        }
    }

    private suspend fun applyBillSideEffects(
        token: String,
        snapshot: ErpSnapshot,
        bill: FeeBill,
        direction: Int,
        adjustStock: Boolean,
        adjustFee: Boolean,
    ) {
        val updatedStudents = if (!adjustFee) emptyList() else adjustStudentFeeDue(snapshot.students, bill, direction)
            .filter { updated -> snapshot.students.firstOrNull { it.id == updated.id }?.feeDue != updated.feeDue }
        if (updatedStudents.isNotEmpty()) {
            repo.upsertRecords(token, "students", updatedStudents, StudentRecord.serializer())
        }
        val updatedInventory = if (!adjustStock) emptyList() else adjustInventoryStock(snapshot, bill, direction)
            .filter { updated -> snapshot.inventory.firstOrNull { it.id == updated.id }?.stock != updated.stock }
        if (updatedInventory.isNotEmpty()) {
            repo.upsertRecords(token, "inventory", updatedInventory, InventoryItem.serializer())
        }
    }

    /**
     * Mark-paid / return with web-identical feeDue and stock adjustments.
     * direction: mark paid applies the paid side effects, return reverses them.
     */
    fun updateBillStatus(bill: FeeBill, newStatus: String, reason: String? = null, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        val busyKey = "bill_status_${bill.id}"
        if (_uiState.value.isBusy(busyKey)) { onResult(false); return }
        val current = snapshot.bills.firstOrNull { it.id == bill.id } ?: bill
        if (current.status == newStatus) { onResult(true); return }
        val allowedTransition =
            (current.status == "pending" && newStatus == "paid") ||
                (current.status == "paid" && newStatus == "returned")
        if (!allowedTransition) {
            _uiState.update { it.copy(errorMessage = "Bill ${bill.billNumber} cannot move from ${current.status} to $newStatus.") }
            onResult(false)
            return
        }
        val updated = current.copy(
            status = newStatus,
            reason = reason?.trim()?.takeIf { it.isNotBlank() } ?: current.reason,
        )
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.upsertRecords(token, "bills", listOf(updated), FeeBill.serializer())
                when {
                    // Stock was already decremented when the bill was created
                    // (web parity), so mark-paid only settles feeDue.
                    newStatus == "paid" && current.status != "paid" ->
                        applyBillSideEffects(token, snapshot, updated, direction = +1, adjustStock = false, adjustFee = true)
                    newStatus == "returned" && current.status == "paid" ->
                        applyBillSideEffects(token, snapshot, current, direction = -1, adjustStock = true, adjustFee = true)
                    else -> Unit
                }
                _uiState.update { state ->
                    val currentSnapshot = state.erpSnapshot ?: snapshot
                    val adjusted = when {
                        newStatus == "paid" && current.status != "paid" -> currentSnapshot.copy(
                            students = adjustStudentFeeDue(currentSnapshot.students, updated, +1),
                        )
                        newStatus == "returned" && current.status == "paid" -> currentSnapshot.copy(
                            students = adjustStudentFeeDue(currentSnapshot.students, current, -1),
                            inventory = adjustInventoryStock(currentSnapshot, current, -1),
                        )
                        else -> currentSnapshot
                    }
                    state.copy(
                        erpSnapshot = adjusted.copy(
                            bills = adjusted.bills.map { if (it.id == updated.id) updated else it },
                        ),
                        statusMessage = if (newStatus == "paid") "Marked ${updated.billNumber} as paid."
                            else "Returned ${updated.billNumber}.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to update ${bill.billNumber}.") }
                onResult(false)
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    /** Delete a pending/returned/cancelled bill; pending deletes restore stock. */
    fun deleteBill(bill: FeeBill, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        val current = snapshot.bills.firstOrNull { it.id == bill.id } ?: bill
        if (current.status !in setOf("pending", "returned", "cancelled")) {
            _uiState.update { it.copy(errorMessage = "Only pending, returned or cancelled bills can be deleted.") }
            onResult(false)
            return
        }
        val busyKey = "bills_del_${bill.id}"
        if (_uiState.value.isBusy(busyKey)) { onResult(false); return }
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.deleteRecord(token, "bills", current.id)
                if (current.status == "pending") {
                    applyBillSideEffects(token, snapshot, current, direction = -1, adjustStock = true, adjustFee = false)
                }
                _uiState.update { state ->
                    val currentSnapshot = state.erpSnapshot ?: snapshot
                    state.copy(
                        erpSnapshot = currentSnapshot.copy(
                            bills = currentSnapshot.bills.filterNot { it.id == current.id },
                            inventory = if (current.status == "pending") {
                                adjustInventoryStock(currentSnapshot, current, -1)
                            } else {
                                currentSnapshot.inventory
                            },
                        ),
                        statusMessage = "Deleted bill ${current.billNumber}.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to delete bill.") }
                onResult(false)
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    /**
     * Student CSV import (phase 4 hardened, mirrors web rules):
     * Name, Class, Section, Guardian, Phone, CardCode, LoginId(optional),
     * FeeDue(optional, blank = 0). RFC 4180 parsing; class and real guardian
     * phone required; no fake phone/card code; duplicate LoginId/CardCode
     * abort before ID allocation; per-class roll numbers; fee-plan
     * enrollment is not automatic. Saves in chunks of 50 with retry reusing
     * the same allocated record/Login IDs.
     */
    fun importStudentsCsv(csvText: String, onResult: (Boolean, String) -> Unit = { _, _ -> }) {
        if (blockIfRolePreviewing()) {
            onResult(false, ROLE_PREVIEW_READ_ONLY_MESSAGE)
            return
        }
        val session = _uiState.value.staffSession ?: run { onResult(false, "Sign in required."); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false, "Data not loaded yet."); return }
        if (_uiState.value.isBusy("student_csv_import")) { onResult(false, "Import already running."); return }

        val importKey = csvText.hashCode()
        val isRetry = pendingCsvImportKey == importKey && pendingCsvImportRecords.isNotEmpty()

        viewModelScope.launch {
            setBusy("student_csv_import", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val parsed: List<StudentRecord>
                if (isRetry) {
                    parsed = pendingCsvImportRecords
                } else {
                    val result = parseStudentCsvImport(
                        csvText = csvText,
                        existingStudents = snapshot.students,
                        existingStaffCardCodes = snapshot.staff.map { it.cardCode },
                        classes = snapshot.classes,
                        sectionsEnabled = snapshot.settings.areSectionsEnabled(),
                    )
                    if (result.errors.isNotEmpty()) {
                        val message = "CSV import aborted (no IDs consumed): " +
                            result.errors.take(3).joinToString(" ") +
                            if (result.errors.size > 3) " (+${result.errors.size - 3} more)" else ""
                        _uiState.update { it.copy(errorMessage = message) }
                        onResult(false, message)
                        return@launch
                    }
                    if (result.rows.isEmpty()) {
                        val message = "No valid rows found. Columns: $STUDENT_CSV_COLUMNS_HINT"
                        _uiState.update { it.copy(errorMessage = message) }
                        onResult(false, message)
                        return@launch
                    }
                    val built = mutableListOf<StudentRecord>()
                    for (row in result.rows) {
                        val loginId = row.explicitLoginId.ifBlank {
                            repo.allocateNextStudentId(
                                idToken = token,
                                currentSettings = snapshot.settings,
                                enrollmentType = "school",
                            ).studentId
                        }
                        built.add(
                            StudentRecord(
                                id = newRecordId("stu-imp"),
                                schoolId = _uiState.value.envConfig.schoolId,
                                loginId = loginId,
                                name = row.name,
                                className = row.className,
                                section = row.section,
                                rollNo = row.rollNo,
                                cardCode = row.cardCode,
                                guardianName = row.guardianName,
                                guardianPhone = row.phone,
                                parentalConsent = false,
                                status = "active",
                                feeDue = row.feeDue,
                                attendancePct = 100.0,
                                lastRemarks = "Imported from CSV/Excel sheet.",
                            )
                        )
                    }
                    parsed = built
                    pendingCsvImportKey = importKey
                    pendingCsvImportRecords = parsed
                    pendingCsvImportDoneChunks = 0
                }

                val chunks = parsed.chunked(50)
                var chunkIndex = pendingCsvImportDoneChunks
                while (chunkIndex < chunks.size) {
                    var lastError: Exception? = null
                    var saved = false
                    for (attempt in 1..3) {
                        try {
                            repo.upsertRecords(token, "students", chunks[chunkIndex], StudentRecord.serializer())
                            saved = true
                            break
                        } catch (e: Exception) {
                            lastError = e
                            if (attempt < 3) kotlinx.coroutines.delay(600L * attempt)
                        }
                    }
                    if (!saved) {
                        val doneCount = chunks.take(chunkIndex).sumOf { it.size }
                        val message = "CSV import partially saved ($doneCount of ${parsed.size}). " +
                            "Import the same file again to retry the remaining students with the same allocated IDs. " +
                            (lastError?.message ?: "")
                        _uiState.update { it.copy(errorMessage = message) }
                        onResult(false, message)
                        return@launch
                    }
                    chunkIndex += 1
                    pendingCsvImportDoneChunks = chunkIndex
                }

                pendingCsvImportKey = null
                pendingCsvImportRecords = emptyList()
                pendingCsvImportDoneChunks = 0
                runCatching {
                    repo.appendAuditLog(
                        token,
                        session.displayName.ifBlank { session.email.ifBlank { "Staff" } },
                        "BULK_IMPORT_STUDENTS",
                        "student",
                        "csv",
                        "Imported ${parsed.size} student records using ID sequence",
                    )
                }
                _uiState.update { state ->
                    val currentSnapshot = state.erpSnapshot ?: snapshot
                    val existingIds = currentSnapshot.students.map { it.id }.toSet()
                    state.copy(
                        erpSnapshot = currentSnapshot.copy(
                            students = parsed.filter { it.id !in existingIds } + currentSnapshot.students
                        ),
                        statusMessage = "Imported ${parsed.size} student(s) from CSV. $STUDENT_CSV_IMPORT_NOTE",
                        errorMessage = null,
                    )
                }
                onResult(true, "Imported ${parsed.size} student(s). $STUDENT_CSV_IMPORT_NOTE")
            } catch (e: Exception) {
                val message = e.message ?: "CSV import failed."
                _uiState.update { it.copy(errorMessage = message) }
                onResult(false, message)
            } finally {
                setBusy("student_csv_import", false)
            }
        }
    }

    fun publishNotice(
        title: String,
        body: String,
        audience: String,
        targetValue: String,
        channel: String = "portal_push",
        status: String = "sent",
        scheduledAt: String = "",
        existingId: String? = null,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("notice_publish")) { onResult(false); return }
        if (title.isBlank() || body.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Notice title and message are required.") }
            onResult(false)
            return
        }
        val effectiveChannel = channel.trim().lowercase(Locale.US)
            .takeIf { it in setOf("portal_push", "whatsapp", "both") } ?: "portal_push"
        val effectiveStatus = status.trim().lowercase(Locale.US)
            .takeIf { it in setOf("sent", "scheduled") } ?: "sent"
        val nowText = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date())
        val effectiveScheduledAt = scheduledAt.trim().ifBlank { nowText }
        val parsedSchedule = runCatching {
            SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).apply { isLenient = false }
                .parse(effectiveScheduledAt)
        }.getOrNull()
        if (parsedSchedule == null) {
            _uiState.update { it.copy(errorMessage = "Enter schedule as yyyy-MM-dd HH:mm, for example 2027-01-05 09:30.") }
            onResult(false)
            return
        }
        if (effectiveStatus == "scheduled" && parsedSchedule.time <= System.currentTimeMillis()) {
            _uiState.update { it.copy(errorMessage = "Scheduled time must be in the future. Choose a later date and time.") }
            onResult(false)
            return
        }
        val sectionsEnabled = snapshot.settings.areSectionsEnabled()
        val effectiveAudience = if (!sectionsEnabled && audience == "section") "class" else audience
        val recipientCount = when (effectiveAudience) {
            "everyone" -> snapshot.students.size
            "class" -> snapshot.students.count {
                it.className.equals(targetValue.trim(), ignoreCase = true) ||
                    (!sectionsEnabled && com.successsarthi.app.data.model.splitClassTag(targetValue, false).first.equals(it.className, ignoreCase = true))
            }
            "section" -> snapshot.students.count {
                com.successsarthi.app.data.model.formatClassLabel(it.className, it.section, true).equals(targetValue.trim(), ignoreCase = true)
            }
            "student" -> 1
            else -> snapshot.students.size
        }
        val existing = existingId?.let { id -> snapshot.notices.firstOrNull { it.id == id } }
        val notice = NoticeRecord(
            id = existing?.id ?: newRecordId("ntc"),
            schoolId = _uiState.value.envConfig.schoolId,
            title = title.trim(),
            body = body.trim(),
            audience = effectiveAudience,
            targetValue = targetValue.trim(),
            channel = effectiveChannel,
            templateName = existing?.templateName?.ifBlank { "school_notice_v1" } ?: "school_notice_v1",
            scheduledAt = effectiveScheduledAt,
            status = effectiveStatus,
            recipientCount = recipientCount,
            optInCount = existing?.optInCount ?: recipientCount,
            senderName = existing?.senderName ?: session.displayName.ifBlank { "School Admin" },
            senderRole = existing?.senderRole ?: session.role,
        )
        viewModelScope.launch {
            setBusy("notice_publish", true)
            try {
                repo.upsertRecords(session.idToken, "notices", listOf(notice), NoticeRecord.serializer())
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val nextNotices = if (existing != null) {
                        currentSnapshot.notices.map { n -> if (n.id == notice.id) notice else n }
                    } else {
                        listOf(notice) + currentSnapshot.notices
                    }
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(notices = nextNotices),
                        statusMessage = when {
                            existing != null -> "Notice updated."
                            effectiveStatus == "scheduled" -> "Notice scheduled for $effectiveScheduledAt."
                            else -> "Notice published."
                        },
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to publish notice.") }
                onResult(false)
            } finally {
                setBusy("notice_publish", false)
            }
        }
    }

    fun publishAcademicItem(
        kind: String,
        className: String,
        section: String,
        subject: String,
        title: String,
        slot: String,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        val item = AcademicItem(
            kind = kind,
            className = className.trim().ifBlank { "Grade 5" },
            section = if (snapshot.settings.areSectionsEnabled()) section.trim().ifBlank { "A" } else "",
            subject = subject.trim(),
            title = title.trim(),
            dateOrSlot = slot.trim().ifBlank { SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()) },
        )
        saveAcademicItem(item, onResult)
    }

    fun saveAcademicItem(
        draft: AcademicItem,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("academic_publish")) { onResult(false); return }
        if (draft.title.isBlank() || draft.subject.isBlank()) {
            _uiState.update { it.copy(errorMessage = "Subject and title are required.") }
            onResult(false)
            return
        }
        val sectionsEnabled = snapshot.settings.areSectionsEnabled()
        val normalizedKind = draft.kind.trim().lowercase(Locale.US).ifBlank { "homework" }
        val resolvedDueDate = draft.dueDate.trim().ifBlank {
            if (normalizedKind == "homework") tomorrowIsoDate() else ""
        }
        val cleanedCols = draft.tableColumns.map { it.trim() }.filter { it.isNotBlank() }
        val cleanedRows = if (cleanedCols.isNotEmpty()) {
            draft.tableRows.map { row ->
                cleanedCols.indices.map { idx -> row.getOrNull(idx)?.trim().orEmpty() }
            }.filter { row -> row.any { it.isNotBlank() } }
        } else {
            emptyList()
        }
        val resolvedPublishedAt = if (draft.published) {
            draft.publishedAt?.takeIf { it.isNotBlank() } ?: todayIsoDateLocal()
        } else {
            draft.publishedAt
        }
        val item = draft.copy(
            id = draft.id.ifBlank { newRecordId("acd") },
            kind = normalizedKind,
            className = draft.className.trim().ifBlank { "Grade 5" },
            section = if (sectionsEnabled) draft.section.trim().ifBlank { "A" } else "",
            subject = draft.subject.trim(),
            title = draft.title.trim(),
            dateOrSlot = draft.dateOrSlot.trim().ifBlank { SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()) },
            teacherName = draft.teacherName.ifBlank { session.displayName.ifBlank { "Faculty" } },
            description = draft.description.trim(),
            dueDate = resolvedDueDate,
            published = draft.published,
            publishedAt = resolvedPublishedAt,
            tableColumns = cleanedCols,
            tableRows = cleanedRows,
        )
        viewModelScope.launch {
            setBusy("academic_publish", true)
            try {
                repo.upsertRecords(session.idToken, "academics", listOf(item), AcademicItem.serializer())
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val updatedList = if (currentSnapshot.academics.any { a -> a.id == item.id }) {
                        currentSnapshot.academics.map { a -> if (a.id == item.id) item else a }
                    } else {
                        listOf(item) + currentSnapshot.academics
                    }
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(academics = updatedList),
                        statusMessage = when {
                            draft.id.isBlank() && item.published -> "Academic entry published."
                            draft.id.isBlank() -> "Academic draft saved."
                            item.published -> "Academic entry updated."
                            else -> "Academic draft updated."
                        },
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to save academic item.") }
                onResult(false)
            } finally {
                setBusy("academic_publish", false)
            }
        }
    }

    fun deleteAcademicItem(id: String) {
        if (blockIfRolePreviewing()) return
        val session = _uiState.value.staffSession ?: return
        val snapshot = _uiState.value.erpSnapshot ?: return
        val busyKey = "acd_del_$id"
        if (_uiState.value.isBusy(busyKey)) return
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                repo.deleteRecord(session.idToken, "academics", id)
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(
                            academics = currentSnapshot.academics.filterNot { a -> a.id == id }
                        ),
                        statusMessage = "Deleted academic entry.",
                        errorMessage = null,
                    )
                }
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to delete academic entry.") }
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    suspend fun uploadMediaToR2(
        folder: String,
        fileName: String,
        contentType: String,
        bytes: ByteArray,
        width: Int? = null,
        height: Int? = null,
        magicHex: String? = null,
    ): Result<UploadedMediaResult> {
        if (blockIfRolePreviewing()) throw IllegalStateException(ROLE_PREVIEW_READ_ONLY_MESSAGE)
        // Last-line enforcement for every caller: sniff the real type, cap
        // images at 5 MiB with the exact shared message, and always send
        // dimensions + magic header the presign API now requires.
        val sniffedMime = ImageUploadPolicy.sniffMime(bytes)
        val effectiveContentType: String
        val effectiveFileName: String
        var effectiveWidth = width
        var effectiveHeight = height
        if (contentType.startsWith("image/") || sniffedMime?.startsWith("image/") == true) {
            if (bytes.size.toLong() > ImageUploadPolicy.MAX_IMAGE_BYTES) {
                return Result.failure(IllegalArgumentException(ImageUploadPolicy.IMAGE_TOO_LARGE_MESSAGE))
            }
            if (sniffedMime == null || sniffedMime !in ImageUploadPolicy.STORED_IMAGE_MIME_TYPES) {
                return Result.failure(
                    IllegalArgumentException(
                        if (sniffedMime in ImageUploadPolicy.CONVERTIBLE_IMAGE_MIME_TYPES) {
                            "BMP and HEIC/HEIF images must be converted to JPG, PNG or WebP before upload."
                        } else {
                            ImageUploadPolicy.UNSUPPORTED_IMAGE_MESSAGE
                        }
                    )
                )
            }
            effectiveContentType = sniffedMime
            effectiveFileName = ImageUploadPolicy.normalizeFileNameExtension(fileName, sniffedMime)
            if (effectiveWidth == null || effectiveHeight == null) {
                val gifDims = if (sniffedMime == "image/gif") ImageUploadPolicy.gifDimensions(bytes) else null
                if (gifDims != null) {
                    effectiveWidth = gifDims.first
                    effectiveHeight = gifDims.second
                } else {
                    val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                    if (bounds.outWidth > 0 && bounds.outHeight > 0) {
                        effectiveWidth = bounds.outWidth
                        effectiveHeight = bounds.outHeight
                    }
                }
            }
            val w = effectiveWidth
            val h = effectiveHeight
            if (w == null || h == null) {
                return Result.failure(IllegalArgumentException("Image file appears corrupted or unreadable."))
            }
            if (!ImageUploadPolicy.dimensionsWithinLimits(w, h)) {
                return Result.failure(IllegalArgumentException(ImageUploadPolicy.IMAGE_DIMENSIONS_MESSAGE))
            }
        } else {
            effectiveContentType = contentType
            effectiveFileName = fileName
        }
        val effectiveMagicHex = ImageUploadPolicy.magicHeaderHex(bytes)
        return try {
            val staff = _uiState.value.staffSession
            val student = _uiState.value.studentSession
            val token = when {
                folder.startsWith("payment-proofs") && student != null -> student.token
                staff != null -> maybeRefreshStaffToken(staff).idToken
                student != null -> student.token
                else -> null
            }
            val schoolId = _uiState.value.envConfig.schoolId
            val tPresignStart = System.nanoTime()
            val presign = repo.presignUpload(
                token = token,
                schoolId = schoolId,
                folder = folder,
                fileName = effectiveFileName,
                contentType = effectiveContentType,
                fileSize = bytes.size.toLong(),
                magicHeaderHex = effectiveMagicHex,
                width = effectiveWidth,
                height = effectiveHeight,
                contentHash = ImageUploadPolicy.sha256Hex(bytes),
            )
            val presignMs = (System.nanoTime() - tPresignStart) / 1_000_000L
            if (presign.configured && !presign.uploadUrl.isNullOrBlank()) {
                val tPutStart = System.nanoTime()
                repo.uploadBytesToPresignedUrl(presign.uploadUrl, bytes, effectiveContentType)
                val putMs = (System.nanoTime() - tPutStart) / 1_000_000L
                if (presignMs >= 1_500L || putMs >= 2_500L) {
                    android.util.Log.w(
                        "SarthiUpload",
                        "Slow upload ($folder, ${bytes.size}B): presign=${presignMs}ms put=${putMs}ms",
                    )
                }
                val resolvedUrl = presign.publicUrl?.takeIf { it.isNotBlank() }
                    ?: presign.downloadUrl?.takeIf { it.isNotBlank() }
                    ?: if (!token.isNullOrBlank() && effectiveContentType.startsWith("image/")) {
                        runCatching { repo.presignDownload(token, presign.key).downloadUrl }.getOrNull().orEmpty()
                    } else {
                        ""
                    }
                Result.success(
                    UploadedMediaResult(
                        url = resolvedUrl,
                        key = presign.key,
                        fileName = effectiveFileName,
                        contentType = effectiveContentType,
                        size = bytes.size.toLong(),
                        usedR2 = true,
                    )
                )
            } else if (effectiveContentType.startsWith("image/")) {
                val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
                Result.success(
                    UploadedMediaResult(
                        url = "data:$effectiveContentType;base64,$b64",
                        key = "",
                        fileName = effectiveFileName,
                        contentType = effectiveContentType,
                        size = bytes.size.toLong(),
                        usedR2 = false,
                    )
                )
            } else {
                Result.failure(
                    IllegalStateException(
                        presign.message ?: "Object storage (R2) is not configured for PDF uploads."
                    )
                )
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun presignDownloadUrl(key: String): Result<String> {
        val staffToken = _uiState.value.staffSession?.let { maybeRefreshStaffToken(it).idToken }
        val studentToken = _uiState.value.studentSession?.token
        val bearer = staffToken ?: studentToken
            ?: return Result.failure(IllegalStateException("Sign in required to download attachments."))
        return try {
            val resp = repo.presignDownload(bearer, key)
            if (resp.downloadUrl.isBlank()) {
                Result.failure(IllegalStateException("Download URL was empty."))
            } else {
                Result.success(resp.downloadUrl)
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun deleteR2Object(key: String) {
        if (blockIfRolePreviewing()) return
        if (key.isBlank()) return
        val staff = _uiState.value.staffSession ?: return
        viewModelScope.launch {
            runCatching {
                val token = maybeRefreshStaffToken(staff).idToken
                repo.deleteR2Object(token, key)
            }
        }
    }

    fun publishWebsiteConfig(
        config: WebsiteConfig,
        note: String? = null,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("website_publish")) return
        viewModelScope.launch {
            setBusy("website_publish", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val resp = repo.publishWebsite(token, _uiState.value.envConfig.schoolId, config, note)
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val nextSettings = currentSnapshot.settings.copy(
                        websiteConfig = resp.websiteConfig,
                        websiteDraft = null,
                        websiteHistory = resp.websiteHistory,
                    )
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(settings = nextSettings),
                        publicSettings = nextSettings,
                        statusMessage = "Published website configuration v${resp.version}.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to publish website.") }
                onResult(false)
            } finally {
                setBusy("website_publish", false)
            }
        }
    }

    fun rollbackWebsiteConfig(
        version: Int,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("website_publish")) return
        viewModelScope.launch {
            setBusy("website_publish", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val resp = repo.rollbackWebsite(token, _uiState.value.envConfig.schoolId, version)
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    val nextSettings = currentSnapshot.settings.copy(
                        websiteConfig = resp.websiteConfig,
                        websiteDraft = null,
                        websiteHistory = resp.websiteHistory,
                    )
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(settings = nextSettings),
                        publicSettings = nextSettings,
                        statusMessage = "Rolled back website to v$version (published as v${resp.version}).",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to rollback website.") }
                onResult(false)
            } finally {
                setBusy("website_publish", false)
            }
        }
    }

    fun updateUserRole(targetUserId: String, role: String, approvalStatus: String) {
        if (blockIfRolePreviewing()) return
        val session = _uiState.value.staffSession ?: return
        val busyKey = "user_role_$targetUserId"
        if (_uiState.value.isBusy(busyKey)) return
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                repo.updateUserAccess(session.idToken, targetUserId, role, approvalStatus)
                _uiState.update { it.copy(statusMessage = "Updated user role to $role ($approvalStatus).", errorMessage = null) }
                refreshStaffWorkspace(session.idToken)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Could not update user access.") }
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    fun retryNotification(notificationId: String, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val busyKey = "notif_retry_$notificationId"
        if (_uiState.value.isBusy(busyKey)) { onResult(false); return }
        viewModelScope.launch {
            setBusy(busyKey, true)
            try {
                repo.retryNotification(session.idToken, notificationId)
                _uiState.update { it.copy(statusMessage = "Notification retry queued.", errorMessage = null) }
                refreshStaffWorkspace(session.idToken)
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Could not retry notification.") }
                onResult(false)
            } finally {
                setBusy(busyKey, false)
            }
        }
    }

    fun saveSchoolSettings(settings: SchoolSettings, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        val snapshot = _uiState.value.erpSnapshot ?: run { onResult(false); return }
        if (_uiState.value.isBusy("settings_save")) return
        viewModelScope.launch {
            setBusy("settings_save", true)
            try {
                repo.saveSettings(session.idToken, settings)
                _uiState.update {
                    val currentSnapshot = it.erpSnapshot ?: snapshot
                    it.copy(
                        erpSnapshot = currentSnapshot.copy(settings = settings),
                        publicSettings = settings,
                        statusMessage = "School branding & settings saved to backend.",
                        errorMessage = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(errorMessage = e.message ?: "Failed to save settings.") }
                onResult(false)
            } finally {
                setBusy("settings_save", false)
            }
        }
    }

    // ---- In-App Notification Centre & FCM Registration ----

    private fun currentNotificationBearer(): String? =
        _uiState.value.staffSession?.idToken?.takeIf { it.isNotBlank() }
            ?: _uiState.value.studentSession?.token?.takeIf { it.isNotBlank() }

    fun registerDeviceFcmToken(context: Context? = null) {
        if (blockIfRolePreviewing()) return
        val bearer = currentNotificationBearer() ?: return
        viewModelScope.launch {
            val stored = sessionStore.getFcmToken()
            val token = if (context != null) {
                SarthiNotificationHelper.fetchCurrentFcmToken(context)?.also {
                    sessionStore.saveFcmToken(it)
                } ?: stored
            } else {
                stored
            }
            if (token.isBlank()) return@launch
            val deviceId = sessionStore.getOrCreateDeviceInstallId()
            notificationRepo.registerFcmToken(
                bearerToken = bearer,
                fcmToken = token,
                deviceId = deviceId,
            )
        }
    }

    fun openNotificationCenter() {
        _uiState.update { it.copy(notificationSheetOpen = true) }
        refreshNotifications(reset = true)
    }

    fun closeNotificationCenter() {
        _uiState.update { it.copy(notificationSheetOpen = false) }
    }

    fun selectNotificationCategory(category: String) {
        _uiState.update { it.copy(notificationsCategory = category) }
        refreshNotifications(reset = true, categoryOverride = category)
    }

    fun refreshNotifications(reset: Boolean = true, categoryOverride: String? = null) {
        val bearer = currentNotificationBearer() ?: return
        val category = categoryOverride ?: _uiState.value.notificationsCategory
        val offset = if (reset) 0 else _uiState.value.notificationItems.size
        viewModelScope.launch {
            _uiState.update { it.copy(notificationsLoading = true, notificationsError = null) }
            try {
                val res = notificationRepo.fetchNotifications(
                    bearerToken = bearer,
                    category = category,
                    limit = 20,
                    offset = offset,
                )
                _uiState.update { prev ->
                    val merged = if (reset) {
                        res.items
                    } else {
                        val existingIds = prev.notificationItems.map { it.id }.toSet()
                        prev.notificationItems + res.items.filter { it.id !in existingIds }
                    }
                    prev.copy(
                        notificationItems = merged,
                        unreadNotificationCount = res.unreadCount,
                        notificationsHasMore = res.hasMore,
                        notificationsLoading = false,
                        notificationsError = null,
                    )
                }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        notificationsLoading = false,
                        notificationsError = e.message ?: "Unable to load notifications.",
                    )
                }
            }
        }
    }

    fun markAllNotificationsRead() {
        if (blockIfRolePreviewing()) return
        val bearer = currentNotificationBearer() ?: return
        viewModelScope.launch {
            val ok = notificationRepo.markAllRead(bearer)
            if (ok) {
                _uiState.update { prev ->
                    prev.copy(
                        unreadNotificationCount = 0,
                        notificationItems = prev.notificationItems.map { it.copy(isRead = true) },
                    )
                }
            }
        }
    }

    fun onNotificationClicked(item: InAppNotificationItem) {
        val bearer = currentNotificationBearer()
        // Preview is read-only: navigate, but do not mark owner notifications read.
        if (!item.isRead && bearer != null && !isRolePreviewing()) {
            viewModelScope.launch {
                notificationRepo.markNotificationRead(bearer, item.id)
                _uiState.update { prev ->
                    prev.copy(
                        unreadNotificationCount = (prev.unreadNotificationCount - 1).coerceAtLeast(0),
                        notificationItems = prev.notificationItems.map {
                            if (it.id == item.id) it.copy(isRead = true) else it
                        },
                    )
                }
            }
        }
        _uiState.update {
            it.copy(
                notificationSheetOpen = false,
                pendingDeepLinkRoute = item.actionRoute.ifBlank { "overview" },
            )
        }
    }

    fun handlePushDeepLink(actionRoute: String?, notificationId: String?) {
        val route = actionRoute?.trim()?.takeIf { it.isNotBlank() } ?: return
        val bearer = currentNotificationBearer()
        if (!notificationId.isNullOrBlank() && bearer != null) {
            viewModelScope.launch {
                notificationRepo.markNotificationRead(bearer, notificationId)
                refreshNotifications(reset = true)
            }
        }
        _uiState.update { it.copy(pendingDeepLinkRoute = route) }
    }

    fun consumePendingDeepLink() {
        _uiState.update { it.copy(pendingDeepLinkRoute = null) }
    }

    // ---- Fee Management, QR Payments, Offers & Receipts ----

    fun loadPublicFeeOffers(className: String? = null) {
        viewModelScope.launch {
            _uiState.update { it.copy(publicFeeOffersLoading = true) }
            try {
                val offers = repo.loadPublicFeeOffers(className)
                _uiState.update { it.copy(publicFeeOffers = offers, publicFeeOffersLoading = false) }
            } catch (_: Exception) {
                _uiState.update { it.copy(publicFeeOffersLoading = false) }
            }
        }
    }

    fun loadStudentFeeOverview(silent: Boolean = false) {
        val token = _uiState.value.studentSession?.token ?: return
        if (silent && _uiState.value.studentFeeLoading) return
        studentFeeOverviewLoaded = true
        viewModelScope.launch {
            if (!silent) {
                _uiState.update { it.copy(studentFeeLoading = true, studentFeeError = null) }
            }
            try {
                val overview = repo.loadStudentFeeOverview(token)
                _uiState.update {
                    it.copy(
                        studentFeeOverview = overview,
                        studentFeeLoading = false,
                        studentFeeError = null,
                    )
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        studentFeeLoading = false,
                        studentFeeError = if (silent) {
                            it.studentFeeError
                        } else {
                            e.message ?: "Unable to load fee details."
                        },
                    )
                }
            }
        }
    }

    fun calculateFeeQuote(
        billingPeriods: List<String>,
        offerId: String? = null,
        studentId: String? = null,
        className: String? = null,
    ) {
        if (billingPeriods.isEmpty()) {
            _uiState.update { it.copy(activeFeeQuote = null) }
            return
        }
        val bearer = _uiState.value.studentSession?.token
            ?: _uiState.value.staffSession?.idToken
        val schoolId = _uiState.value.envConfig.schoolId
        viewModelScope.launch {
            _uiState.update { it.copy(feeQuoteLoading = true) }
            try {
                val quote = repo.calculateFeeQuote(
                    request = FeeQuoteRequest(
                        schoolId = schoolId,
                        studentId = studentId,
                        className = className,
                        billingPeriods = emptyList(), // server derives pending months/amount from ledger
                        offerId = offerId?.takeIf { it.isNotBlank() },
                    ),
                    bearerToken = bearer,
                )
                _uiState.update { it.copy(activeFeeQuote = quote, feeQuoteLoading = false) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        activeFeeQuote = FeeQuoteDto(rejectionReason = e.message ?: "Unable to compute quote."),
                        feeQuoteLoading = false,
                    )
                }
            }
        }
    }

    fun clearActiveFeeQuote() {
        _uiState.update { it.copy(activeFeeQuote = null) }
    }

    fun submitStudentFeePayment(
        request: FeePaymentSubmissionRequest,
        onResult: (Result<FeePaymentSubmissionDto>) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(Result.failure(IllegalStateException(ROLE_PREVIEW_READ_ONLY_MESSAGE))); return }
        val token = _uiState.value.studentSession?.token ?: run {
            onResult(Result.failure(IllegalStateException("Student sign-in required.")))
            return
        }
        if (_uiState.value.isBusy("fee_submit")) return
        viewModelScope.launch {
            setBusy("fee_submit", true)
            try {
                val submitted = repo.submitFeePayment(token, request)
                _uiState.update {
                    it.copy(
                        lastFeeSubmission = submitted,
                        statusMessage = "Payment proof submitted for verification.",
                        studentFeeError = null,
                    )
                }
                loadStudentFeeOverview()
                onResult(Result.success(submitted))
            } catch (e: Exception) {
                val msg = e.message ?: "Payment submission failed."
                _uiState.update { it.copy(studentFeeError = msg) }
                onResult(Result.failure(e))
            } finally {
                setBusy("fee_submit", false)
            }
        }
    }

    fun clearLastFeeSubmission() {
        _uiState.update { it.copy(lastFeeSubmission = null) }
    }

    fun loadFeeReceipt(receiptId: String) {
        val bearer = _uiState.value.studentSession?.token
            ?: _uiState.value.staffSession?.idToken
            ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(feeReceiptLoading = true) }
            try {
                val receipt = repo.loadFeeReceipt(bearer, receiptId)
                _uiState.update { it.copy(activeFeeReceipt = receipt, feeReceiptLoading = false) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        feeReceiptLoading = false,
                        errorMessage = e.message ?: "Unable to load receipt.",
                    )
                }
            }
        }
    }

    fun clearActiveFeeReceipt() {
        _uiState.update { it.copy(activeFeeReceipt = null) }
    }

    fun loadAdminBillingData(
        statusFilter: String = "pending_verification",
        silent: Boolean = false,
    ) {
        val session = _uiState.value.staffSession ?: return
        if (silent && _uiState.value.adminFeeLoading) return
        lastAdminBillingStatusFilter = statusFilter
        adminBillingLoaded = true
        viewModelScope.launch {
            if (!silent) {
                _uiState.update { it.copy(adminFeeLoading = true, adminFeeError = null) }
            }
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val settingsResult = runCatching { repo.loadBillingSettings(token) }
                val offersResult = runCatching { repo.loadFeeOffers(token) }
                val submissionsResult = runCatching { repo.loadFeeSubmissions(token, statusFilter) }
                val firstError = listOf(settingsResult, offersResult, submissionsResult)
                    .firstNotNullOfOrNull { it.exceptionOrNull() }
                _uiState.update { prev ->
                    prev.copy(
                        adminBillingSettings = settingsResult.getOrNull() ?: prev.adminBillingSettings,
                        adminFeeOffers = offersResult.getOrNull() ?: prev.adminFeeOffers,
                        adminFeeSubmissions = submissionsResult.getOrNull() ?: prev.adminFeeSubmissions,
                        adminFeeLoading = false,
                        // Never hide a sync failure behind stale cached data
                        // on an explicit load; silent polls keep the last
                        // error instead of spamming a new one each cycle.
                        adminFeeError = if (silent) prev.adminFeeError else firstError?.message,
                    )
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        adminFeeLoading = false,
                        adminFeeError = if (silent) {
                            it.adminFeeError
                        } else {
                            e.message ?: "Unable to load billing data."
                        },
                    )
                }
            }
        }
    }

    fun loadAdminFeeSubmissions(statusFilter: String = "all") {
        val session = _uiState.value.staffSession ?: return
        lastAdminBillingStatusFilter = statusFilter
        adminBillingLoaded = true
        viewModelScope.launch {
            _uiState.update { it.copy(adminFeeLoading = true, adminFeeError = null) }
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val submissions = repo.loadFeeSubmissions(token, statusFilter)
                _uiState.update { it.copy(adminFeeSubmissions = submissions, adminFeeLoading = false) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        adminFeeLoading = false,
                        adminFeeError = e.message ?: "Unable to load payment submissions.",
                    )
                }
            }
        }
    }

    fun loadAdminStudentFeeOverview(studentId: String) {
        val session = _uiState.value.staffSession ?: return
        if (studentId.isBlank()) return
        viewModelScope.launch {
            _uiState.update { it.copy(adminFeeLoading = true, adminFeeError = null) }
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val overview = repo.loadAdminStudentFeeOverview(token, studentId)
                _uiState.update { it.copy(adminStudentFeeOverview = overview, adminFeeLoading = false) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(
                        adminFeeLoading = false,
                        adminFeeError = e.message ?: "Unable to load student fee ledger.",
                    )
                }
            }
        }
    }

    fun saveBillingSettings(settings: BillingSettingsDto, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        if (_uiState.value.isBusy("billing_settings_save")) return
        viewModelScope.launch {
            setBusy("billing_settings_save", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val saved = repo.saveBillingSettings(token, settings)
                _uiState.update {
                    it.copy(
                        adminBillingSettings = saved,
                        statusMessage = "QR & UPI billing settings saved.",
                        adminFeeError = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(adminFeeError = e.message ?: "Failed to save billing settings.") }
                onResult(false)
            } finally {
                setBusy("billing_settings_save", false)
            }
        }
    }

    fun saveFeeOffer(offer: FeeOfferDto, isEdit: Boolean, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        if (_uiState.value.isBusy("fee_offer_save")) { onResult(false); return }
        viewModelScope.launch {
            setBusy("fee_offer_save", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val saved = if (isEdit && offer.id.isNotBlank()) {
                    repo.updateFeeOffer(token, offer)
                } else {
                    repo.createFeeOffer(token, offer)
                }
                _uiState.update { prev ->
                    val updated = if (isEdit) {
                        prev.adminFeeOffers.map { if (it.id == saved.id) saved else it }
                    } else {
                        listOf(saved) + prev.adminFeeOffers
                    }
                    prev.copy(
                        adminFeeOffers = updated,
                        statusMessage = if (isEdit) "Offer updated." else "Offer created.",
                        adminFeeError = null,
                    )
                }
                onResult(true)
                // Authoritative refetch so this device matches server/other admins.
                loadAdminBillingData()
            } catch (e: Exception) {
                _uiState.update { it.copy(adminFeeError = e.message ?: "Failed to save offer.") }
                onResult(false)
            } finally {
                setBusy("fee_offer_save", false)
            }
        }
    }

    fun deleteFeeOffer(offer: FeeOfferDto, onResult: (Boolean) -> Unit = {}) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        if (offer.id.isBlank() || _uiState.value.isBusy("fee_offer_delete_${offer.id}")) return
        viewModelScope.launch {
            setBusy("fee_offer_delete_${offer.id}", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.deleteFeeOffer(token, offer.id)
                _uiState.update { prev ->
                    prev.copy(
                        adminFeeOffers = prev.adminFeeOffers.filterNot { it.id == offer.id },
                        statusMessage = "Offer deleted.",
                        adminFeeError = null,
                    )
                }
                onResult(true)
                loadAdminBillingData()
            } catch (e: Exception) {
                _uiState.update { it.copy(adminFeeError = e.message ?: "Failed to delete offer.") }
                onResult(false)
            } finally {
                setBusy("fee_offer_delete_${offer.id}", false)
            }
        }
    }

    fun verifyFeeSubmission(
        submissionId: String,
        verifiedAmountPaise: Long,
        allocations: List<FeeAllocationInputDto> = emptyList(),
        allowUnallocatedOnly: Boolean = false,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        if (_uiState.value.isBusy("fee_verify_$submissionId")) return
        viewModelScope.launch {
            setBusy("fee_verify_$submissionId", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val updated = repo.verifyFeeSubmission(token, submissionId, verifiedAmountPaise, allocations, allowUnallocatedOnly)
                _uiState.update { prev ->
                    prev.copy(
                        adminFeeSubmissions = prev.adminFeeSubmissions.map { existing ->
                            if (existing.id == submissionId) {
                                existing.copy(
                                    status = updated.status.ifBlank { "verified" },
                                    verifiedAmountPaise = updated.verifiedAmountPaise ?: verifiedAmountPaise,
                                    receiptId = updated.receiptId ?: existing.receiptId,
                                    receiptNumber = updated.receiptNumber ?: existing.receiptNumber,
                                )
                            } else {
                                existing
                            }
                        },
                        statusMessage = "Payment verified & receipt issued.",
                        adminFeeError = null,
                    )
                }
                onResult(true)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _uiState.update { it.copy(adminFeeError = e.message ?: "Failed to verify payment.") }
                onResult(false)
            } finally {
                setBusy("fee_verify_$submissionId", false)
            }
        }
    }

    fun correctStudentFee(studentId: String, scope: String, periods: List<String>, effectiveFromPeriod: String?, effectiveToPeriod: String?, monthlyFeePaise: Long, reason: String, className: String? = null, section: String? = null) {
        if (blockIfRolePreviewing()) return
        val session = _uiState.value.staffSession ?: return
        viewModelScope.launch {
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.updateStudentFee(token, studentId, StudentFeeUpdateRequest(
                    schoolId = _uiState.value.envConfig.schoolId,
                    feeChange = FeeChangeRequestDto(scope = scope, monthlyFeePaise = monthlyFeePaise, periods = periods, effectiveFromPeriod = effectiveFromPeriod, effectiveToPeriod = effectiveToPeriod, className = className, section = section, reason = reason, idempotencyKey = "fee-change-$studentId-${System.currentTimeMillis()}"),
                    reason = reason,
                ))
                _uiState.update { it.copy(statusMessage = "Fee corrected; ledger refreshed.", adminFeeError = null) }
                loadAdminStudentFeeOverview(studentId)
            } catch (e: Exception) { _uiState.update { it.copy(adminFeeError = e.message ?: "Fee correction failed.") } }
        }
    }
    fun applyAdvance(studentId: String, sourceSubmissionId: String, allocations: List<FeeAllocationInputDto>, reason: String) {
        if (blockIfRolePreviewing()) return
        val session = _uiState.value.staffSession ?: return
        viewModelScope.launch {
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.applyAdvance(token, studentId, sourceSubmissionId, allocations, reason)
                _uiState.update { it.copy(statusMessage = "Advance applied to selected months.", adminFeeError = null) }
                loadAdminStudentFeeOverview(studentId)
            } catch (e: Exception) { _uiState.update { it.copy(adminFeeError = e.message ?: "Advance apply failed.") } }
        }
    }
    fun reverseOrRefund(studentId: String, submissionId: String, kind: String, amountPaise: Long, allocations: List<FeeAllocationInputDto>, unallocatedPaise: Long, reason: String) {
        if (blockIfRolePreviewing()) return
        val session = _uiState.value.staffSession ?: return
        viewModelScope.launch {
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.reverseOrRefund(token, submissionId, kind, amountPaise, allocations, unallocatedPaise, reason)
                _uiState.update { it.copy(statusMessage = "Payment $kind recorded; original preserved.", adminFeeError = null) }
                loadAdminStudentFeeOverview(studentId)
            } catch (e: Exception) { _uiState.update { it.copy(adminFeeError = e.message ?: "Refund/reversal failed.") } }
        }
    }
    fun recordCounterPayment(studentId: String, amountPaise: Long, allocations: List<FeeAllocationInputDto>, paymentMode: String = "cash") {
        if (blockIfRolePreviewing()) return
        val session = _uiState.value.staffSession ?: return
        viewModelScope.launch {
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.recordCounterPayment(token, studentId, amountPaise, allocations, paymentMode, "counter-$studentId-${System.currentTimeMillis()}")
                _uiState.update { it.copy(statusMessage = "Counter payment allocated to selected months.", adminFeeError = null) }
                loadAdminStudentFeeOverview(studentId)
            } catch (e: Exception) { _uiState.update { it.copy(adminFeeError = e.message ?: "Counter payment failed.") } }
        }
    }
    fun rejectFeeSubmission(
        submissionId: String,
        reason: String,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        if (_uiState.value.isBusy("fee_reject_$submissionId")) return
        viewModelScope.launch {
            setBusy("fee_reject_$submissionId", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val updated = repo.rejectFeeSubmission(token, submissionId, reason)
                _uiState.update { prev ->
                    prev.copy(
                        adminFeeSubmissions = prev.adminFeeSubmissions.map { existing ->
                            if (existing.id == submissionId) {
                                existing.copy(
                                    status = updated.status.ifBlank { "rejected" },
                                    rejectionReason = updated.rejectionReason ?: reason.trim(),
                                )
                            } else {
                                existing
                            }
                        },
                        statusMessage = "Payment submission rejected.",
                        adminFeeError = null,
                    )
                }
                onResult(true)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _uiState.update { it.copy(adminFeeError = e.message ?: "Failed to reject payment.") }
                onResult(false)
            } finally {
                setBusy("fee_reject_$submissionId", false)
            }
        }
    }

    fun triggerMonthlyBilling(
        period: String?,
        dryRun: Boolean,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        if (_uiState.value.isBusy("monthly_billing_run")) return
        viewModelScope.launch {
            setBusy("monthly_billing_run", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val resp = repo.generateMonthlyBilling(
                    token,
                    GenerateMonthlyBillingRequest(
                        schoolId = _uiState.value.envConfig.schoolId,
                        period = period?.takeIf { it.isNotBlank() },
                        dryRun = dryRun,
                    ),
                )
                _uiState.update {
                    it.copy(
                        lastMonthlyBillingResult = resp,
                        statusMessage = resp.message ?: if (dryRun) {
                            "Dry run complete: ${resp.createdCount} invoice(s) would be generated."
                        } else {
                            "Generated ${resp.createdCount} invoice(s) for ${resp.period}."
                        },
                        adminFeeError = null,
                    )
                }
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(adminFeeError = e.message ?: "Monthly billing run failed.") }
                onResult(false)
            } finally {
                setBusy("monthly_billing_run", false)
            }
        }
    }

    fun enrollStudentFeePlan(
        request: AdminEnrollFeeRequest,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        if (_uiState.value.isBusy("fee_enroll")) return
        viewModelScope.launch {
            setBusy("fee_enroll", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                repo.enrollStudentFee(token, request)
                _uiState.update { it.copy(statusMessage = "Student fee enrollment saved.", adminFeeError = null) }
                loadAdminStudentFeeOverview(request.studentId)
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(adminFeeError = e.message ?: "Failed to enroll fee plan.") }
                onResult(false)
            } finally {
                setBusy("fee_enroll", false)
            }
        }
    }

    /** Pre-send SMS diagnosis for the reminder dialog (names/booleans only). */
    fun loadSmsStatus() {
        val session = _uiState.value.staffSession ?: return
        viewModelScope.launch {
            _uiState.update { it.copy(smsStatus = null, smsStatusError = null) }
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val status = repo.loadSmsStatus(token)
                _uiState.update { it.copy(smsStatus = status, smsStatusError = null) }
            } catch (e: Exception) {
                _uiState.update {
                    it.copy(smsStatusError = e.message ?: "Unable to check SMS configuration.")
                }
            }
        }
    }

    fun sendFeeReminder(
        studentId: String,
        billingPeriods: List<String>,
        message: String? = null,
        selectedPhones: List<String> = emptyList(),
        selectedEmail: String? = null,
        channels: List<String> = listOf("portal"),
        onResponse: ((FeeReminderResponse?) -> Unit)? = null,
        onResult: (Boolean) -> Unit = {},
    ) {
        if (blockIfRolePreviewing()) { onResult(false); return }
        val session = _uiState.value.staffSession ?: run { onResult(false); return }
        if (_uiState.value.isBusy("fee_remind")) return
        val cleanedMsg = message?.trim()?.takeIf { it.isNotBlank() }
        val cleanedEmail = selectedEmail?.trim()?.takeIf { it.isNotBlank() }
        val cleanedPhones = selectedPhones.map { it.trim() }.filter { it.isNotBlank() }.distinct()
        viewModelScope.launch {
            setBusy("fee_remind", true)
            try {
                val token = maybeRefreshStaffToken(session).idToken
                val response = repo.sendFeeReminder(
                    token,
                    SendFeeReminderRequest(
                        schoolId = _uiState.value.envConfig.schoolId,
                        studentId = studentId,
                        billingPeriods = emptyList(), // server derives pending months/amount from ledger
                        message = cleanedMsg,
                        customMessage = cleanedMsg,
                        selectedPhones = cleanedPhones.takeIf { it.isNotEmpty() },
                        selectedEmail = cleanedEmail,
                        channels = ReminderChannelsDto(
                            sms = "sms" in channels,
                            email = "email" in channels,
                            portal = "portal" in channels,
                        ),
                    ),
                )
                val statusParts = buildList {
                    if ("portal" in channels) add("Portal notified")
                    if ("email" in channels) {
                        add(
                            when {
                                response.emailQueued || response.emailStatus == "sent" || response.emailStatus == "queued" -> "Email queued"
                                response.emailStatus == "skipped_unconfigured" -> "Email skipped (unconfigured)"
                                cleanedEmail.isNullOrBlank() -> "Email skipped (no email)"
                                else -> "Email ${response.emailStatus ?: "pending"}"
                            }
                        )
                    }
                    if ("sms" in channels) {
                        add(
                            smsReminderLabel(
                                status = response.smsStatus,
                                missing = response.smsMissing,
                                error = response.smsReason,
                                recipientCount = cleanedPhones.size,
                            )
                        )
                    }
                    unknownFeeBannerText(
                        response.unknownFeePeriods,
                        response.outstandingPaise,
                        "result",
                    )?.let { add(it) }
                }
                val summaryMsg =
                    if (statusParts.isNotEmpty()) statusParts.joinToString(" · ") else "Fee reminder sent."
                _uiState.update { it.copy(statusMessage = summaryMsg, adminFeeError = null) }
                onResponse?.invoke(response)
                onResult(true)
            } catch (e: Exception) {
                _uiState.update { it.copy(adminFeeError = e.message ?: "Failed to send reminder.") }
                onResponse?.invoke(null)
                onResult(false)
            } finally {
                setBusy("fee_remind", false)
            }
        }
    }

    override fun onCleared() {
        super.onCleared()
        offlineBannerDismissJob?.cancel()
        val cm = connectivityManagerRef
        val cb = networkCallbackRef
        if (cm != null && cb != null) {
            runCatching { cm.unregisterNetworkCallback(cb) }
        }
        container.voiceAnnouncer.shutdown()
    }

    class Factory(private val container: AppContainer) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return SarthiViewModel(container) as T
        }
    }
}
