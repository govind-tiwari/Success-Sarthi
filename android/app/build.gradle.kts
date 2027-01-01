import groovy.json.JsonSlurper

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

fun readPropOrEnv(propName: String, envName: String, defaultValue: String = ""): String {
    val fromProp = (project.findProperty(propName) as String?)?.trim()
    if (!fromProp.isNullOrEmpty()) return fromProp
    val fromEnv = System.getenv(envName)?.trim()
    if (!fromEnv.isNullOrEmpty()) return fromEnv
    return defaultValue
}

// Strict dual-environment setup matching src/lib/config/environment.ts:
// - UAT (default): Vercel + Supabase via /api/uat/erp & /api/auth/student/*
// - Production: AWS Amplify Gen 3 PostgreSQL (default: postgres) via shared /api/* routes,
//   or legacy AppSync mode (/api/aws/*) when explicitly built with -PBACKEND_PROVIDER=aws.
val configuredEnvTag: String = readPropOrEnv("APP_ENV_LABEL", "APP_ENV_LABEL", "uat").lowercase()
val isProductionBuild: Boolean = configuredEnvTag == "production" || configuredEnvTag == "prod"
val rawBackendProvider: String = readPropOrEnv(
    "BACKEND_PROVIDER",
    "NEXT_PUBLIC_BACKEND_PROVIDER",
    if (isProductionBuild) "postgres" else "supabase",
).lowercase()
// Production always uses the shared HTTPS API backed by Amplify PostgreSQL.
// The legacy "aws"/AppSync mode is intentionally coerced to postgres: its
// repository stubs fees/offers/admin flows and caused website/APK divergence.
val configuredBackendProvider: String = if (isProductionBuild) "postgres" else "supabase"

val defaultBaseUrl = if (isProductionBuild) "https://www.successsarathi.com" else "https://success-sarthi.vercel.app"
val explicitPropUrl: String = (project.findProperty("SARTHI_API_BASE_URL") as String?)?.trim().orEmpty()
    .ifEmpty { (project.findProperty("APP_URL") as String?)?.trim().orEmpty() }
val envAppUrl: String = System.getenv("SARTHI_API_BASE_URL")?.trim().orEmpty()
    .ifEmpty { System.getenv("APP_URL")?.trim().orEmpty() }
val usableEnvUrl: String = if (
    envAppUrl.contains("://ais-dev-") || envAppUrl.contains("://ais-pre-")
) {
    ""
} else {
    envAppUrl
}
val configuredApiBaseUrl: String = explicitPropUrl
    .ifEmpty { usableEnvUrl }
    .ifEmpty { defaultBaseUrl }
    .trimEnd('/')
val configuredSchoolId: String = readPropOrEnv("SCHOOL_ID", "NEXT_PUBLIC_SCHOOL_ID", "success-sarthi")

// Read optional Firebase public web client config from repo root so we never hardcode keys in Kotlin
val firebaseConfigFile = listOf(
    rootProject.file("firebase-applet-config.json"),
    rootProject.file("../firebase-applet-config.json"),
).firstOrNull { it.exists() } ?: rootProject.file("firebase-applet-config.json")
@Suppress("UNCHECKED_CAST")
val firebaseJson: Map<String, Any?> = if (firebaseConfigFile.exists()) {
    try {
        JsonSlurper().parse(firebaseConfigFile) as? Map<String, Any?> ?: emptyMap()
    } catch (_: Exception) {
        emptyMap()
    }
} else {
    emptyMap()
}

val firebaseApiKey: String = readPropOrEnv(
    "FIREBASE_API_KEY",
    "FIREBASE_API_KEY",
    (firebaseJson["apiKey"] as? String).orEmpty()
)
val firebaseProjectId: String = readPropOrEnv(
    "FIREBASE_PROJECT_ID",
    "FIREBASE_PROJECT_ID",
    (firebaseJson["projectId"] as? String).orEmpty()
)
val googleWebClientId: String = readPropOrEnv(
    "GOOGLE_WEB_CLIENT_ID",
    "GOOGLE_WEB_CLIENT_ID",
    (firebaseJson["oAuthClientId"] as? String).orEmpty()
)
val firebaseAppId: String = readPropOrEnv(
    "FIREBASE_APP_ID",
    "FIREBASE_APP_ID",
    (firebaseJson["appId"] as? String).orEmpty()
)
val firebaseSenderId: String = readPropOrEnv(
    "FIREBASE_SENDER_ID",
    "FIREBASE_SENDER_ID",
    (firebaseJson["messagingSenderId"] as? String).orEmpty()
)
val firebaseStorageBucket: String = readPropOrEnv(
    "FIREBASE_STORAGE_BUCKET",
    "FIREBASE_STORAGE_BUCKET",
    (firebaseJson["storageBucket"] as? String).orEmpty()
)

fun String.escapeForBuildConfig(): String = this.replace("\\", "\\\\").replace("\"", "\\\"")

android {
    namespace = "com.successsarthi.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.successsarthi.app"
        minSdk = 24
        targetSdk = 36
        versionCode = readPropOrEnv("VERSION_CODE", "VERSION_CODE", "2").toIntOrNull() ?: 1
        versionName = readPropOrEnv("VERSION_NAME", "VERSION_NAME", "1.1.0")

        buildConfigField("String", "APP_ENV", "\"${(if (isProductionBuild) "production" else "uat").escapeForBuildConfig()}\"")
        buildConfigField("String", "API_BASE_URL", "\"${configuredApiBaseUrl.escapeForBuildConfig()}\"")
        buildConfigField("String", "BACKEND_PROVIDER", "\"${configuredBackendProvider.escapeForBuildConfig()}\"")
        buildConfigField("String", "SCHOOL_ID", "\"${configuredSchoolId.escapeForBuildConfig()}\"")
        buildConfigField("String", "FIREBASE_API_KEY", "\"${firebaseApiKey.escapeForBuildConfig()}\"")
        buildConfigField("String", "FIREBASE_PROJECT_ID", "\"${firebaseProjectId.escapeForBuildConfig()}\"")
        buildConfigField("String", "FIREBASE_APP_ID", "\"${firebaseAppId.escapeForBuildConfig()}\"")
        buildConfigField("String", "FIREBASE_SENDER_ID", "\"${firebaseSenderId.escapeForBuildConfig()}\"")
        buildConfigField("String", "FIREBASE_STORAGE_BUCKET", "\"${firebaseStorageBucket.escapeForBuildConfig()}\"")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"${googleWebClientId.escapeForBuildConfig()}\"")
        buildConfigField("String", "AWS_REGION", "\"${readPropOrEnv("AWS_REGION", "AWS_REGION", "ap-south-1").escapeForBuildConfig()}\"")
    }

    signingConfigs {
        val workspaceDebugKeystore = rootProject.file("debug.keystore")
        if (workspaceDebugKeystore.exists()) {
            create("debugConfig") {
                storeFile = workspaceDebugKeystore
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
        val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
        val keystorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
        val keyAliasEnv = System.getenv("ANDROID_KEY_ALIAS")
        val keyPasswordEnv = System.getenv("ANDROID_KEY_PASSWORD")
        if (!keystorePath.isNullOrBlank() && !keystorePassword.isNullOrBlank() && !keyAliasEnv.isNullOrBlank()) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = keystorePassword
                keyAlias = keyAliasEnv
                keyPassword = keyPasswordEnv ?: keystorePassword
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = if (isProductionBuild) "" else ".uat"
            signingConfig = signingConfigs.findByName("debugConfig") ?: signingConfigs.getByName("debug")
            resValue("string", "app_name", if (isProductionBuild) "Sarthi" else "Sarthi UAT")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.findByName("release")
                ?: signingConfigs.findByName("debugConfig")
                ?: signingConfigs.getByName("debug")
            resValue("string", "app_name", if (isProductionBuild) "Sarthi" else "Sarthi UAT")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    buildFeatures {
        compose = true
        buildConfig = true
        resValues = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.androidx.navigation.compose)

    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)

    implementation(libs.okhttp)
    implementation(libs.okhttp.logging)
    implementation(libs.coil.compose)
    implementation(libs.androidx.datastore.preferences)

    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services)
    implementation(libs.google.identity.googleid)
    implementation(libs.firebase.messaging)
}
