package com.successsarthi.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.successsarthi.app.ui.screens.NfcReaderScreen
import com.successsarthi.app.ui.screens.PasswordResetScreen
import com.successsarthi.app.ui.screens.PublicHomeScreen
import com.successsarthi.app.ui.screens.SignInDialog
import com.successsarthi.app.ui.screens.StaffErpScreen
import com.successsarthi.app.ui.screens.StudentPortalScreen
import com.successsarthi.app.ui.screens.VirtualCardScreen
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

        setContent {
            SuccessSarthiTheme {
                val state by viewModel.uiState.collectAsStateWithLifecycle()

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
                            onCardRead = viewModel::processNfcCardRead,
                            onSyncPendingQueue = viewModel::syncPendingNfcQueue,
                            onOpenVirtualCard = viewModel::openVirtualCardMode,
                        )
                    }
                    state.route == AppRoute.VIRTUAL_CARD -> {
                        VirtualCardScreen(
                            state = state,
                            readerManager = appContainer.nfcReaderManager,
                            onBack = viewModel::closeNfcSubScreen,
                            onRefreshCard = viewModel::refreshVirtualCard,
                            onToggleEnabled = viewModel::setVirtualCardEnabled,
                        )
                    }
                    state.route == AppRoute.STUDENT_PORTAL -> {
                        StudentPortalScreen(
                            state = state,
                            onRefresh = { viewModel.refreshStudentPortal() },
                            onChangePassword = viewModel::openVoluntaryPasswordChange,
                            onOpenVirtualCard = viewModel::openVirtualCardMode,
                            onBackHome = viewModel::navigateToHome,
                            onSignOut = viewModel::signOut,
                        )
                    }
                    state.route == AppRoute.STAFF_PORTAL -> {
                        StaffErpScreen(
                            state = state,
                            readerManager = appContainer.nfcReaderManager,
                            onRefresh = { viewModel.refreshStaffWorkspace() },
                            onBackHome = viewModel::navigateToHome,
                            onSignOut = viewModel::signOut,
                            onOpenNfcReaderMode = viewModel::openNfcReaderMode,
                            onOpenVirtualCardMode = viewModel::openVirtualCardMode,
                            onRecordNfcTap = viewModel::recordNfcTap,
                            onUpdateAdmissionStatus = viewModel::updateAdmissionStatus,
                            onAddStudent = viewModel::addStudent,
                            onUpdateStudent = viewModel::updateStudent,
                            onSaveClass = viewModel::saveSchoolClass,
                            onSaveStaff = viewModel::saveStaffMember,
                            onResetStudentPassword = viewModel::resetStudentPassword,
                            onCreateQuickBill = viewModel::createQuickBill,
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
            }
        }
    }
}
