package com.successsarthi.app.config

import com.successsarthi.app.BuildConfig

enum class AppEnvironment(val wireValue: String, val label: String) {
    UAT("uat", "UAT (Supabase)"),
    PRODUCTION("production", "Production (AWS Amplify)");

    companion object {
        fun from(raw: String): AppEnvironment = when (raw.trim().lowercase()) {
            "production", "prod" -> PRODUCTION
            else -> UAT
        }
    }
}

enum class BackendProvider(val wireValue: String, val displayName: String) {
    SUPABASE("supabase", "Supabase PostgreSQL (UAT)"),
    POSTGRES("postgres", "AWS Amplify PostgreSQL (Production)"),
    AWS("aws", "AWS Amplify Gen 2 / AppSync (Production)");

    companion object {
        fun resolveFor(env: AppEnvironment, configured: String = ""): BackendProvider = when (env) {
            AppEnvironment.UAT -> SUPABASE
            // Legacy aws/AppSync builds are coerced to the shared Postgres API
            // so every production APK talks to the same source of truth as web.
            AppEnvironment.PRODUCTION -> POSTGRES
        }
    }
}

data class AppEnvironmentConfig(
    val appEnv: AppEnvironment,
    val backendProvider: BackendProvider,
    val apiBaseUrl: String,
    val schoolId: String,
    val awsRegion: String,
    val firebaseApiKey: String,
    val firebaseProjectId: String,
    val googleWebClientId: String,
) {
    val isProduction: Boolean get() = appEnv == AppEnvironment.PRODUCTION
    val usePostgresApi: Boolean get() = backendProvider == BackendProvider.POSTGRES
    val usesSharedApiRoutes: Boolean get() = !isProduction || usePostgresApi
    val isApiConfigured: Boolean get() = apiBaseUrl.startsWith("https://") || apiBaseUrl.startsWith("http://")
    val isFirebaseGoogleConfigured: Boolean
        get() = firebaseApiKey.isNotBlank() && googleWebClientId.isNotBlank()

    companion object {
        fun fromBuildConfig(): AppEnvironmentConfig {
            val env = AppEnvironment.from(BuildConfig.APP_ENV)
            return AppEnvironmentConfig(
                appEnv = env,
                backendProvider = BackendProvider.resolveFor(env, BuildConfig.BACKEND_PROVIDER),
                apiBaseUrl = BuildConfig.API_BASE_URL.trimEnd('/'),
                schoolId = BuildConfig.SCHOOL_ID.ifBlank { "success-sarthi" },
                awsRegion = BuildConfig.AWS_REGION.ifBlank { "ap-south-1" },
                firebaseApiKey = BuildConfig.FIREBASE_API_KEY,
                firebaseProjectId = BuildConfig.FIREBASE_PROJECT_ID,
                googleWebClientId = BuildConfig.GOOGLE_WEB_CLIENT_ID,
            )
        }
    }
}
