package com.successsarthi.app

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.successsarthi.app.notifications.NotificationCenterSheet
import com.successsarthi.app.notifications.SarthiNotificationHelper
import com.successsarthi.app.ui.screens.NfcReaderScreen
import com.successsarthi.app.ui.screens.PasswordResetScreen
import com.successsarthi.app.ui.screens.PublicHomeScreen
import com.successsarthi.app.ui.screens.SignInDialog
import com.successsarthi.app.ui.screens.StaffErpScreen
import com.successsarthi.app.ui.screens.StudentPortalScreen
import com.successsarthi.app.ui.state.AppRoute
import com.successsarthi.app.ui.state.SarthiViewModel
import com.successsarthi.app.ui.theme.SuccessSarthiTheme

class MainActivity : ComponentActivity() {

    private val appContainer: AppContainer
        get() = (application as SarthiApplication).container

    private val viewModel: SarthiViewModel by viewModels {
        SarthiViewModel.Factory(appContainer)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handleNotificationIntent(intent)

        setContent {
            SuccessSarthiTheme {
                val state by viewModel.uiState.collectAsStateWithLifecycle()
                // Cross-admin sync: refetch shared server data whenever the
                // app returns to foreground (throttled inside the ViewModel),
                // instead of requiring a manual restart/refresh.
                val lifecycleOwner = LocalLifecycleOwner.current
                DisposableEffect(lifecycleOwner) {
                    val observer = LifecycleEventObserver { _, event ->
                        if (event == Lifecycle.Event.ON_RESUME) {
                            viewModel.refreshActiveSessionSilently()
                        }
                    }
                    lifecycleOwner.lifecycle.addObserver(observer)
                    onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
                }
                val notificationPermLauncher = rememberLauncherForActivityResult(
                    contract = ActivityResultContracts.RequestPermission(),
                ) { _ ->
                    viewModel.registerDeviceFcmToken(this@MainActivity)
                }

                val isSignedInPortal = state.route == AppRoute.STAFF_PORTAL || state.route == AppRoute.STUDENT_PORTAL
                LaunchedEffect(isSignedInPortal, state.staffSession?.userId, state.studentSession?.studentId) {
                    if (isSignedInPortal) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                            !SarthiNotificationHelper.hasNotificationPermission(this@MainActivity)
                        ) {
                            notificationPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        } else {
                            viewModel.registerDeviceFcmToken(this@MainActivity)
                        }
                    }
                }

                if (state.route != AppRoute.PUBLIC_HOME) {
                    BackHandler {
                        when {
                            state.voluntaryPasswordChangeOpen -> viewModel.closeVoluntaryPasswordChange()
                            state.route == AppRoute.NFC_READER || state.route == AppRoute.VIRTUAL_CARD -> {
                                viewModel.closeNfcSubScreen()
                            }
                            state.route != AppRoute.FORCE_PASSWORD_RESET -> viewModel.navigateToHome()
                        }
                    }
                }

                when {
                    state.voluntaryPasswordChangeOpen && state.studentSession != null -> {
                        PasswordResetScreen(
                            loginId = state.studentSession!!.loginId,
                            forced = false,
                            onSubmit = viewModel::changeStudentPassword,
                            onCancelOrSignOut = viewModel::closeVoluntaryPasswordChange,
                        )
                    }
                    state.route == AppRoute.FORCE_PASSWORD_RESET && state.studentSession != null -> {
                        PasswordResetScreen(
                            loginId = state.studentSession!!.loginId,
                            forced = true,
                            onSubmit = viewModel::changeStudentPassword,
                            onCancelOrSignOut = viewModel::signOut,
                        )
                    }
                    state.route == AppRoute.NFC_READER -> {
                        NfcReaderScreen(
                            state = state,
                            readerManager = appContainer.nfcReaderManager,
                            onBack = viewModel::closeNfcSubScreen,
                            onRefreshConfig = viewModel::loadNfcReaderConfig,
                            onSelectReader = viewModel::selectNfcReader,
                            onSelectSession = viewModel::selectNfcSession,
                            onToggleOfflineQueue = viewModel::setOfflineQueueEnabled,
                            onToggleVoiceAlerts = viewModel::toggleVoiceAlerts,
                            onTestVoiceAlert = viewModel::testVoiceAlert,
                            onCardRead = viewModel::processNfcCardRead,
                            onSyncPendingQueue = viewModel::syncPendingNfcQueue,
                        )
                    }
                    state.route == AppRoute.STUDENT_PORTAL -> {
                        StudentPortalScreen(
                            state = state,
                            onRefresh = { viewModel.refreshStudentPortal() },
                            onOpenNotifications = viewModel::openNotificationCenter,
                            onConsumeDeepLink = viewModel::consumePendingDeepLink,
                            onChangePassword = viewModel::openVoluntaryPasswordChange,
                            onBackHome = viewModel::navigateToHome,
                            onSignOut = viewModel::signOut,
                        )
                    }
                    state.route == AppRoute.STAFF_PORTAL || state.route == AppRoute.VIRTUAL_CARD -> {
                        StaffErpScreen(
                            state = state,
                            readerManager = appContainer.nfcReaderManager,
                            onRefresh = { viewModel.refreshStaffWorkspace() },
                            onOpenNotifications = viewModel::openNotificationCenter,
                            onConsumeDeepLink = viewModel::consumePendingDeepLink,
                            onBackHome = viewModel::navigateToHome,
                            onSignOut = viewModel::signOut,
                            onOpenNfcReaderMode = viewModel::openNfcReaderMode,
                            onGlobalNfcCardRead = viewModel::processNfcCardRead,
                            onToggleVoiceAlerts = viewModel::toggleVoiceAlerts,
                            onTestVoiceAlert = viewModel::testVoiceAlert,
                            onDismissAttendancePopup = viewModel::dismissAttendancePopup,
                            onRecordNfcTap = viewModel::recordNfcTap,
                            onUpdateAdmissionStatus = viewModel::updateAdmissionStatus,
                            onAddStudent = viewModel::addStudent,
                            onUpdateStudent = viewModel::updateStudent,
                            onSaveClass = viewModel::saveSchoolClass,
                            onSaveStaff = viewModel::saveStaffMember,
                            onResetStudentPassword = viewModel::resetStudentPassword,
                            onCreateQuickBill = viewModel::createCounterBill,
                            onPublishNotice = viewModel::publishNotice,
                            onPublishAcademic = viewModel::publishAcademicItem,
                            onSubmitExamMarks = viewModel::submitExamMarks,
                            onUpsertContentItem = viewModel::upsertContentItem,
                            onDeleteContentItem = viewModel::deleteContentItem,
                            onUpdateUserRole = viewModel::updateUserRole,
                            onSaveSettings = viewModel::saveSchoolSettings,
                            onPingHealth = viewModel::checkServerHealth,
                        )
                    }
                    else -> {
                        PublicHomeScreen(
                            state = state,
                            onOpenSignIn = viewModel::openLoginModal,
                            onOpenPortal = viewModel::openCurrentPortalIfSignedIn,
                            onSignOutPending = viewModel::signOut,
                            onRefreshHealth = viewModel::checkServerHealth,
                            onSubmitAdmission = viewModel::submitAdmissionEnquiry,
                            onClearBanner = viewModel::clearBanner,
                        )
                    }
                }

                if (state.loginModalOpen) {
                    SignInDialog(
                        schoolName = state.erpSnapshot?.settings?.schoolName?.ifBlank { null }
                            ?: state.publicSettings.schoolName.ifBlank { "Success Sarthi" },
                        isProduction = state.envConfig.isProduction,
                        authLoading = state.authLoading,
                        authError = state.authError,
                        onDismiss = viewModel::closeLoginModal,
                        onStudentLogin = viewModel::studentLogin,
                        onGoogleSignIn = viewModel::signInWithGoogle,
                    )
                }

                if (state.notificationSheetOpen) {
                    NotificationCenterSheet(
                        items = state.notificationItems,
                        unreadCount = state.unreadNotificationCount,
                        selectedCategory = state.notificationsCategory,
                        isLoading = state.notificationsLoading,
                        hasMore = state.notificationsHasMore,
                        errorMessage = state.notificationsError,
                        onDismiss = viewModel::closeNotificationCenter,
                        onSelectCategory = viewModel::selectNotificationCategory,
                        onRefresh = { viewModel.refreshNotifications(reset = true) },
                        onLoadMore = { viewModel.refreshNotifications(reset = false) },
                        onMarkAllRead = viewModel::markAllNotificationsRead,
                        onClickItem = viewModel::onNotificationClicked,
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleNotificationIntent(intent)
    }

    private fun handleNotificationIntent(intent: Intent?) {
        val actionRoute = intent?.getStringExtra(SarthiNotificationHelper.EXTRA_ACTION_ROUTE)
        val notificationId = intent?.getStringExtra(SarthiNotificationHelper.EXTRA_NOTIFICATION_ID)
        if (!actionRoute.isNullOrBlank()) {
            viewModel.handlePushDeepLink(actionRoute, notificationId)
            intent.removeExtra(SarthiNotificationHelper.EXTRA_ACTION_ROUTE)
            intent.removeExtra(SarthiNotificationHelper.EXTRA_NOTIFICATION_ID)
        }
    }
}
