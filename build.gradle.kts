plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
}

// Keep APK/build outputs at the standard root app/build/ location when invoked from repo root
// (e.g., Google AI Studio streaming emulator & Install via USB), without affecting `gradle -p android`.
project(":app") {
    layout.buildDirectory.set(rootProject.layout.projectDirectory.dir("app/build"))
}
