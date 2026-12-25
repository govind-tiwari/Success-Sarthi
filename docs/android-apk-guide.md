# Success Sarthi Android APK Guide

The Android app uses a **Trusted Web Activity (TWA)** shell under `/android/` powered by your live Next.js application and exact same backend:

- **UAT APK** (`com.successsarthi.app.uat`): connects to `https://success-sarthi.vercel.app` (Firebase Auth + Supabase).
- **Production APK** (`com.successsarthi.app`): connects to your AWS Amplify URL (Firebase Auth + AWS backend).

Because it runs inside Android's Chrome engine rather than an embedded WebView, **Google Sign-In**, `HttpOnly` Student ID sessions, Cloudflare R2 uploads, and future web updates work identically without maintaining two separate codebases.

---

## Option 1: Build & Download the APK via GitHub Actions (Recommended)

1. Push this repository to GitHub.
2. Open your repo on GitHub → **Actions** tab → **Build Android APK** → **Run workflow**.
3. Choose:
   - `env_label`: `uat` (or `production`)
   - `app_url`: `https://success-sarthi.vercel.app` (or your AWS Amplify production URL)
   - `build_type`: `debug` (for direct phone testing) or `release`
4. When the run turns green, open it and download the artifact ZIP under **Artifacts** (`success-sarthi-uat-debug-apk`), unzip it, copy the `.apk` to your Android phone, and tap to install (allow *Install unknown apps* when prompted).

> **Note:** Check the **Print APK SHA-256 fingerprint** step in the workflow logs and copy the `SHA-256` value for the next step.

---

## Remove the Chrome Address Bar (True Full-Screen App)

1. Open `public/.well-known/assetlinks.json`.
2. Replace `REPLACE_WITH_UAT_DEBUG_APK_SHA256_FINGERPRINT` (for UAT) and `REPLACE_WITH_PRODUCTION_RELEASE_APK_SHA256_FINGERPRINT` (for Production) with the exact colon-separated `SHA-256` certificate fingerprints printed by the GitHub Actions run (or `keytool`).
3. Redeploy your web app so `https://<your-domain>/.well-known/assetlinks.json` is publicly reachable with HTTP `200`.
4. Reopen the Android app — Chrome verifies the fingerprint and opens full-screen without any address bar.

---

## Optional: Production Release Signing Secrets

For a signed Production APK (or Google Play upload), add these GitHub Repository Secrets (**Settings → Secrets and variables → Actions**):

- `ANDROID_KEYSTORE_BASE64`: base64 contents of your `.jks` keystore (`base64 -w0 release.jks`)
- `ANDROID_KEYSTORE_PASSWORD`: keystore password
- `ANDROID_KEY_ALIAS`: key alias
- `ANDROID_KEY_PASSWORD`: key password

Never commit `.jks` files or passwords into the repository.

---

## Option 2: Build Locally in Android Studio

1. Open the `/android` folder in **Android Studio** (with JDK 17).
2. Let Gradle sync.
3. Run **Build → Build Bundle(s) / APK(s) → Build APK(s)**, or via terminal:
   ```bash
   # UAT APK (Vercel + Supabase)
   gradle -p android assembleDebug -PAPP_URL=https://success-sarthi.vercel.app -PAPP_ENV_LABEL=uat

   # Production APK (AWS Amplify)
   gradle -p android assembleRelease -PAPP_URL=https://your-prod-domain.amplifyapp.com -PAPP_ENV_LABEL=production
   ```
4. Install the generated `.apk` from `android/app/build/outputs/apk/`.
