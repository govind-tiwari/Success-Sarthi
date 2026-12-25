import java.net.URI

plugins {
    id("com.android.application")
}

// One Android project supports both UAT (Vercel + Supabase) and Production (AWS Amplify):
// Override at build time with: ./gradlew assembleDebug -PAPP_URL=https://your-prod-url
val configuredAppUrl: String = (project.findProperty("APP_URL") as String?)
    ?.trim()
    ?.takeIf { it.isNotEmpty() }
    ?: "https://success-sarthi.vercel.app"

val parsedUri = URI(configuredAppUrl)
val configuredHost: String = parsedUri.host ?: "success-sarthi.vercel.app"
val configuredEnvTag: String = (project.findProperty("APP_ENV_LABEL") as String?)
    ?.trim()
    ?.lowercase()
    ?.takeIf { it.isNotEmpty() }
    ?: if (configuredHost.contains("vercel.app")) "uat" else "prod"

android {
    namespace = "com.successsarthi.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.successsarthi.app"
        minSdk = 24
        targetSdk = 35
        versionCode = (project.findProperty("VERSION_CODE") as String?)?.toIntOrNull() ?: 1
        versionName = (project.findProperty("VERSION_NAME") as String?) ?: "1.0.0"

        // Inject exact same live web app URL & host into AndroidManifest + Trusted Web Activity
        manifestPlaceholders["appHost"] = configuredHost
        manifestPlaceholders["defaultUrl"] = configuredAppUrl

        resValue("string", "launch_url", configuredAppUrl)
        resValue("string", "app_host", configuredHost)
        resValue(
            "string",
            "asset_statements",
            """[{\"relation\":[\"delegate_permission/common.handle_all_urls\"],\"target\":{\"namespace\":\"web\",\"site\":\"https://$configuredHost\"}}]"""
        )
    }

    signingConfigs {
        // Optional release signing read strictly from CI/env secrets (never hardcoded)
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
            applicationIdSuffix = if (configuredEnvTag == "uat") ".uat" else ""
            resValue("string", "app_name", if (configuredEnvTag == "uat") "Sarthi UAT" else "Sarthi")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            resValue("string", "app_name", "Sarthi")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(platform("org.jetbrains.kotlin:kotlin-bom:1.8.22"))
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.browser:browser:1.8.0")
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
}
