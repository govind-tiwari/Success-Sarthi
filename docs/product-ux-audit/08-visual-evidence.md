# 08 — Before-and-After Visual Evidence

## Status: Not Captured in This Environment
Genuine runtime screenshots could **not** be captured in this cloud build container due to two verified platform constraints:

1. **Android Emulator / ADB unavailable:** No emulator or physical Android device is attached to this container, so Compose screens cannot be launched or screenshotted here.
2. **Next.js `node_modules` absent:** The `node_modules` directory is not installed in this container, so `next dev` / `next build` and headless browser screenshots cannot be executed here.

Per audit rules, **no mockups, synthetic renders, or fabricated screenshots** are included.

## How to Capture Genuine Visual Evidence
- **Android APK:** Install `.build-outputs/app-debug.apk` on at least one compact (`320–360dp`), one standard (`412dp`), and one tablet/large-font (`1.3x–1.5x`) device or emulator, and capture `PublicHomeScreen`, `StudentPortalScreen`, `StaffPeopleModule`, and `DeveloperControlPlaneScreen` dialogs.
- **Next.js Website:** Run `npm install && npm run build && npm run start` locally (or open the Vercel preview deployment) and capture `360px`, `768px`, `1280px`, and `1440px+` screenshots of `PublicWebsite`, `PortalLoginModal`, `PortalWorkspace`, `OperationsModule`, `CloudStorageSettings`, `SuperAdminDashboard`, and `DeveloperControlPlane` (`Applied Migrations`).
