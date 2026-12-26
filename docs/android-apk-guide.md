# Success Sarthi Native Android App Guide

The `/android/` project is a **native Kotlin + Jetpack Compose + Material 3** Android app (the old TWA wrapper has been completely removed). It connects to the **exact same Next.js backend** that powers the website.

## Dual-Environment Architecture (UAT vs Production)

Strict environment isolation mirrors `src/lib/config/environment.ts`:

| Environment | Application ID | App Name | Repository Adapter | API Routes |
| --- | --- | --- | --- | --- |
| **UAT** (default) | `com.successsarthi.app.uat` | `Sarthi UAT` | `UatApiRepository` | `/api/uat/erp`, `/api/auth/student/*`, `/api/sync/user-event`, `/api/admin/*` (Vercel + Supabase) |
| **Production** | `com.successsarthi.app` | `Sarthi` | `ProductionAwsRepository` | `/api/aws/*` (AWS Amplify Gen 2 / AppSync / DynamoDB — zero Supabase fallback) |

## Backend Compatibility Changes (Non-Breaking)

The website keeps its existing `HttpOnly` cookie sessions unchanged. To support native mobile cleanly:
- `/api/auth/student/login` returns a signed `token` in JSON alongside setting `ss_student_session`.
- `/api/auth/student/change-password` returns the refreshed `token` in JSON alongside updating the cookie.
- `readStudentSessionFromRequest()` checks `Authorization: Bearer <token>` first, then falls back to the `HttpOnly` cookie for web browsers.

## Native Android Features

- **Public School Home**: Campus photography, notices, academic wings, live admission enquiry form, and `/api/health` ping.
- **Student & Parent Portal**: ID + password login, mandatory first-login password reset, overview KPIs, marks, homework/exams, NFC attendance history, fee receipts, notices, and holidays.
- **Role-Based Staff / Teacher / Executive / Owner ERP**: Mirrors `PAGE_ACCESS_MATRIX` with Google Sign-In via **Jetpack Credential Manager** exchanged into a Firebase ID token.
- **Hardware NFC Scanner**: Supports tapping student/staff NTAG213 cards directly against NFC-enabled Android phones (`NfcAdapter` foreground dispatch) plus manual card entry.
- **Production AWS Amplify Scope**: Owner `Cloud` tab displays active environment status and is ready to point at your AWS Amplify domain once `src/app/api/aws/*` resolvers are wired to `amplify_outputs.json`.

## Google Sign-In Setup (Staff / Admin)

The Android app reads `FIREBASE_API_KEY`, `FIREBASE_PROJECT_ID`, and `GOOGLE_WEB_CLIENT_ID` from Gradle properties, CI secrets, or the repo-root `firebase-applet-config.json`.

To enable native Google Sign-In on physical devices:
1. Open **Firebase Console → Project Settings → Your apps → Add Android app**.
2. Register `com.successsarthi.app.uat` (for UAT) and `com.successsarthi.app` (for Production).
3. Add the **SHA-1** certificate fingerprint printed by the GitHub Actions workflow (or `keytool`).
4. Ensure Google Sign-In is enabled under **Authentication → Sign-in method**.

## Building APKs

### Option 1: GitHub Actions
1. Push to GitHub → **Actions** → **Build Android APK** → **Run workflow**.
2. Select `env_label` (`uat` or `production`), `app_url`, and `build_type` (`debug` or `release`).
3. Download the APK from the workflow **Artifacts**.

### Option 2: Local / Terminal
```bash
# UAT APK (Vercel + Supabase)
gradle -p android assembleDebug -PAPP_ENV_LABEL=uat -PAPP_URL=https://success-sarthi.vercel.app

# Production APK (AWS Amplify)
gradle -p android assembleRelease -PAPP_ENV_LABEL=production -PAPP_URL=https://your-prod-domain.amplifyapp.com
```

Optional GitHub secrets for release signing: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
