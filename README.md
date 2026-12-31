# Success Sarathi — Campus ERP, Public Website & Android APK

A unified school management platform pairing a **Next.js 16 (App Router) web application** and a **native Kotlin/Jetpack Compose Android APK** backed by a single **Supabase PostgreSQL** database, **Firebase Authentication + FCM**, **Cloudflare R2** media storage, and **Resend** transactional email.

---

## Live Architecture

| Layer | Technology |
|---|---|
| **Website & API** | Next.js 16.5.3 (Turbopack), React 19, TypeScript, Tailwind CSS v4 |
| **Android APK** | Kotlin 2.2.10, Jetpack Compose (BOM 2025.09.01), Material 3, OkHttp 4.12 |
| **Database** | Supabase PostgreSQL (`erp_records` JSONB + normalized fee, credential, notification & audit tables) |
| **Auth** | Firebase Auth (staff/admin) & HMAC-signed Student/Parent sessions (`ss_student_session`) |
| **Storage** | Cloudflare R2 (presigned upload/download via `/api/storage/r2/*`) |
| **Notifications** | In-app notifications, Firebase Cloud Messaging (Android + Web push), Resend email |
| **Scheduling** | Vercel Cron (`/api/cron/monthly-billing` at `0 0 1 * *`, protected by `CRON_SECRET`) |

---

## Core Modules & Cross-Platform Parity

- **Public Website & Admission Portal** (`src/components/PublicWebsite.tsx`, `PublicHomeScreen.kt`)
  - Live campus branding, real Supabase phone/email/address, copy-to-check contact cards, gallery with consent gating & heart toggle, dynamic CMS sections, public notices, and admission enquiry form with R2 document upload.
  - Dynamically displays active **public class-specific & global fee offers** when an admission class is selected (private student offers are never exposed publicly).
  - Zero dummy fallbacks in live Supabase mode.
- **Complete Fee Management, QR Payment & Offer System** (`supabase/migrations/0012_fee_management_system.sql`, `src/lib/fees/engine.ts`, `src/app/api/fees/**`)
  - Integer-paise (`bigint` / `Long`) financial ledger — zero floating-point arithmetic.
  - Full-month enrollment billing (no proration regardless of enrollment date) and idempotent monthly catch-up generation.
  - **Admin Billing** (`BillingCounterModule.tsx`, `FeeManagementSubTabs.tsx`, `StaffBillingExtensions.kt`): Counter & Receipts, Student Billing Overview & Reminders, Pending Verifications (atomic Verify & Reject with proof preview), Offers & Bundles (`fixed`, `percentage` bps, `bundle`, `advance`; `global`/`class`/`student` scopes), QR & UPI Settings, and Monthly Billing Generator (Dry-Run + Execute).
  - **Parent Portal** (`StudentFeesTab.tsx`, `StudentFeesSection.kt`): KPIs, active eligible offers/bundles, multi-month & advance selector, authoritative server quote breakdown, QR/UPI display & copy, payment proof screenshot upload (`payment-proofs/<studentId>/...`), `"Payment Done — Submit for Verification"`, payment history, and printable receipts (`RCP-YYYY-000001`).
- **People, Classes, Admissions & Staff** (`PeopleClassesModule.tsx`, `StaffPeopleModule.kt`)
  - Full CRUD, enrollment billing, CSV import (web), student ID sequence generation, password reset, DPDP photo consent status, and admission-to-student conversion.
- **NFC Attendance & Reports** (`NfcAttendanceModule.tsx`, `NfcReaderScreen.kt`, `VirtualCardScreen.kt`)
  - Web Serial/keyboard wedge (web) & native ISO-DEP/NDEF/HCE Virtual Student Card (Android), offline tap queue/sync, voice announcements, and attendance report export.
- **Library, Inventory & Holidays** (`OperationsModule.tsx`, `StaffErpModules.kt`, `StaffHolidaysModule.kt`)
  - Full C/R/U/D for inventory/library items (with stock `−/+` controls and legacy delete ID fallback) and Holidays (`holiday`, `exam`, `event`).
- **Website CMS & Brand Studio** (`CmsManagerModule.tsx`, `StaffCmsModule.kt`, `LayeredSvgStudio.tsx`)
  - Draft/publish/rollback website builder, content items CRUD, R2 media upload/crop, and SVG Brand Studio.
- **Automatic Sync & Reliability**
  - Web: in-flight `hydrateSnapshot()` dedupe, delete rollback on failure, `visibilitychange`/`focus` (15s cooldown) + 45s foreground sync.
  - Android: optimistic delete with rollback, floating top `InlineNoticeBanner`, throttled `ON_RESUME` + push auto-sync, 1× automatic retry for idempotent `GET` timeouts (`ApiClient.kt`), parallelized staff workspace loading, and `Server-Timing` slow-request logging.
- **Multi-Admin Notifications**
  - `getActiveAdminEmails` dynamically fans out email notifications to all approved `owner`, `admin`, and `super_admin` profiles (plus `ADMIN_NOTIFICATION_EMAIL`) via Resend from a verified sender domain (`admissions@successsarathi.com`).
  - Independent per-admin in-app read/unread tracking, FCM multi-device push, and decoupled browser push permission UX (`NotificationCenter.tsx`).

---

## Design System & Motion Parity

- **Tokens:** `#0F2942` Navy, Fraunces display, Plus Jakarta Sans body, JetBrains Mono tabular numbers, 8-point spacing grid, and strict `prefers-reduced-motion: reduce` overrides (`src/app/globals.css`, `Theme.kt`).
- **Reusable Web Motion Primitives** (`src/components/ui/motion.tsx`): `MagneticButton`, `HoldToConfirmButton`, `ProgressMorphButton`, `SquashToggle`, `SlidingTabPill`, `BlurMorphIcon`, `PulseConfirmBadge`, `LiquidHeartButton`, `SearchExpand`, `SkeletonHandoff`, `VelocityTiltCard`, `MaskReveal`, `OriginPopover`, `RubberBandScroll`, `RollingNumberText`, and `WordRevealText`.
- **Android Motion Primitives** (`SignatureAnimations.kt`, `MobileErgonomics.kt`, `PolishDetails.kt`): `GlidingSegmentedTabs`, `RollingNumberText`, `HeartPopButton`, `MorphingActionButton`, `tiltAndGlowOnTouch`, `cardOriginTransition`, `PillGrowContainer`, `elasticListOverscroll`, and `WordRevealText`.
- **Shared Empty States:** `EmptyStateCard` on both Web (`src/components/ui/EmptyStateCard.tsx`) and Android with consistent iconography and human-friendly copy.

---

## Database Migrations (`supabase/migrations/`)

Run migrations sequentially in Supabase SQL Editor:
- `0001` – `0011`: Core ERP, auth profiles, notifications/FCM, RBAC/audit fixes, super admin impersonation, developer control plane.
- `0012_fee_management_system.sql`: Integer-paise fee/billing/QR/offer/receipt tables (10 tables with RLS), append-only ledger & audit triggers, `payment_events` collection constraint fix, and atomic `SECURITY DEFINER` RPCs (`next_receipt_number`, `generate_monthly_invoices`, `verify_payment_submission`, `reject_payment_submission`).
- `0013_perf_indexes.sql`: Recency index `idx_admission_enquiries_school_created`.

---

## Environment Variables

Configure these in `.env.local` (local dev) and Vercel (Production / Preview / Development) — **never commit secret values**:

- **App / Environment:** `APP_ENV`, `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_BACKEND_PROVIDER`, `NEXT_PUBLIC_AUTH_PROVIDER`, `NEXT_PUBLIC_STORAGE_PROVIDER`, `NEXT_PUBLIC_SCHOOL_ID`, `SESSION_SECRET`, `STUDENT_SESSION_SECRET`, `IMPERSONATION_SESSION_SECRET`, `DEVELOPER_CONFIG_MASTER_KEY`
- **Supabase:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- **Cloudflare R2:** `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`
- **Email (Resend):** `RESEND_API_KEY`, `RESEND_FROM_EMAIL` *(must be on a Resend-verified domain)*, `ADMIN_NOTIFICATION_EMAIL`, `SUPER_ADMIN_EMAIL`
- **Push (FCM):** `FCM_SERVICE_ACCOUNT_JSON`, `NEXT_PUBLIC_FIREBASE_FCM_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_FCM_API_KEY`, `NEXT_PUBLIC_FIREBASE_FCM_APP_ID`, `NEXT_PUBLIC_FIREBASE_FCM_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_VAPID_KEY`
- **Cron:** `CRON_SECRET`

---

## Local Development & Verification

```bash
# Install dependencies
npm install

# Run web dev server
npm run dev

# Type-check (tsc --noEmit)
npm run lint

# Run automated test suite (node:test + tsx — 113 tests)
npm test

# Production web build
npm run build
```

### Android APK Build

CI builds the APK via `.github/workflows/build-android-apk.yml` using Gradle 9.3.1 (Java 21):

```bash
gradle -p android assembleDebug -PAPP_URL=https://www.successsarathi.com -PAPP_ENV_LABEL=uat
```

---

## Deployment Checklist

1. Apply all Supabase migrations including `0012_fee_management_system.sql` and `0013_perf_indexes.sql`.
2. Add your production domain(s) (e.g., `www.successsarathi.com` and `successsarathi.com`) to Firebase Auth **Authorized domains**.
3. Verify your sending domain in Resend and set `RESEND_FROM_EMAIL` to an address on that domain.
4. Set `CRON_SECRET` in Vercel so `/api/cron/monthly-billing` runs securely on the 1st of each month.
5. Install the latest APK built by GitHub Actions after pushing changes to `main`.
