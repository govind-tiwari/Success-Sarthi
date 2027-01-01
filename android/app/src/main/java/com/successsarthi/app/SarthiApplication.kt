package com.successsarthi.app

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache
import com.successsarthi.app.attendance.AttendanceProcessor
import com.successsarthi.app.attendance.AttendanceVoiceAnnouncer
import com.successsarthi.app.config.AppEnvironment
import com.successsarthi.app.config.AppEnvironmentConfig
import com.successsarthi.app.data.auth.GoogleFirebaseAuthClient
import com.successsarthi.app.data.network.ApiClient
import com.successsarthi.app.data.repository.ProductionAwsRepository
import com.successsarthi.app.data.repository.SchoolRepository
import com.successsarthi.app.data.repository.UatApiRepository
import com.successsarthi.app.data.session.SessionStore
import com.successsarthi.app.nfc.reader.NfcReaderManager
import com.successsarthi.app.notifications.NotificationRepository
import com.successsarthi.app.notifications.SarthiNotificationHelper

class AppContainer(application: Application) {
    val envConfig: AppEnvironmentConfig = AppEnvironmentConfig.fromBuildConfig()
    val apiClient: ApiClient = ApiClient(baseUrl = envConfig.apiBaseUrl)
    val sessionStore: SessionStore = SessionStore(application.applicationContext)
    val googleAuthClient: GoogleFirebaseAuthClient = GoogleFirebaseAuthClient(envConfig, apiClient)
    val nfcReaderManager: NfcReaderManager = NfcReaderManager(application.applicationContext)

    // Strict environment isolation matching Web (src/lib/backend/index.ts):
    // - UAT (supabase) and Production (postgres / AWS Amplify Gen 3) share the Next.js /api/* contract
    // - Explicit Production AppSync mode (aws) routes to ProductionAwsRepository (/api/aws/*)
    val repository: SchoolRepository = when {
        envConfig.usesSharedApiRoutes -> UatApiRepository(envConfig, apiClient)
        else -> ProductionAwsRepository(envConfig, apiClient)
    }

    val attendanceProcessor: AttendanceProcessor = AttendanceProcessor(
        schoolId = envConfig.schoolId,
        repository = repository,
        sessionStore = sessionStore,
    )

    val notificationRepository: NotificationRepository = NotificationRepository(envConfig, apiClient)
    val voiceAnnouncer: AttendanceVoiceAnnouncer = AttendanceVoiceAnnouncer(application.applicationContext)
}

class SarthiApplication : Application(), ImageLoaderFactory {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        SarthiNotificationHelper.createNotificationChannels(this)
        SarthiNotificationHelper.ensureFirebaseInitialized(this)
    }

    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .okHttpClient(container.apiClient.httpClient)
            .memoryCache {
                MemoryCache.Builder(this)
                    .maxSizePercent(0.20)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(cacheDir.resolve("image_cache"))
                    .maxSizeBytes(64L * 1024L * 1024L)
                    .build()
            }
            .crossfade(true)
            .build()
    }
}
