# 01 — Product Architecture Report

## Product Overview
**Success Sarthi** is a multi-tenant school and coaching ERP supporting public admissions websites, role-based staff operations, NFC/RFID smart-card attendance with IST voice announcements, academics/marksheets, fee billing, notices and FCM push alerts, website CMS, R2 media uploads, and an isolated Super Admin Developer Control Plane.

## Confirmed Repository Architecture (Source of Truth)
| Layer | Technology | Entry / Location | Hosting / Runtime |
| --- | --- | --- | --- |
| **Web Application** | Next.js `^16.5.3`, React `19.0.1`, Tailwind CSS `4.3.3` | `src/app/` (6 App Router files + 44 API routes under `src/app/api/**`) | Vercel (`vercel.json`, region `bom1`) |
| **Android APK** | Native Kotlin + Jetpack Compose + Material 3 | `/android/app/` (`compileSdk = 36`, `minSdk = 24`, `targetSdk = 36`, `namespace = com.successsarthi.app`, UAT suffix `.uat`) | Native APK (`.build-outputs/app-debug.apk` & GitHub Actions workflow `.github/workflows/build-android-apk.yml`) |
| **Backend & Database** | Supabase PostgreSQL (UAT) / AWS Amplify `/api/aws/*` (Production) | `supabase/migrations/0001`–`0011`, dual-env isolation in `src/lib/` | Shared backend for both Web and Android (no second backend added) |
| **Storage** | Cloudflare R2 presigned uploads/downloads | `src/app/api/storage/r2/**`, `src/components/ui/UnifiedFileUploader.tsx` | Shared R2 bucket |
| **Notifications** | Firebase Cloud Messaging (FCM) + persistent in-app centre | `src/components/notifications/NotificationCenter.tsx`, `src/lib/notifications/**`, Android `NotificationCenterSheet` | Cross-platform push + DB outbox |

## Legacy / Hybrid Artifacts Retained
- Root `index.html`, `vite.config.ts`, `src/main.tsx`, and `nextjs-pwa-blueprint/next.config.mjs` exist alongside Next.js 16 `src/app/`.
- `tsconfig.json` excludes legacy Vite files and `scripts/prepare-web-build.mjs` prevents accidental root `/app/` shadowing of `src/app/`.
- These files were preserved untouched to avoid unrequested destructive changes.

## Role & Environment Isolation Preserved
- Dual-environment isolation (`UAT` = Vercel + Supabase; `Production` = AWS Amplify) verified intact via unit tests.
- Protected roles: `super_admin` (isolated Developer Control Plane only), `owner`, `executive`, `staff`, `teacher`, and `parent` / student session auth.
- Per-school `sectionsEnabled` customization and Coaching mode remain intact across both platforms.
