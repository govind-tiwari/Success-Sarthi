# 09 — Testing Report

## Executed & Passed
| Check | Command / Tool | Result | Details |
| --- | --- | --- | --- |
| **Android Build** | `compile_applet` | **PASSED** | `Build succeeded - the applet is compiled` |
| **Fresh Debug APK** | `stat -c '%s %y %n' .build-outputs/app-debug.apk` | **PASSED** | `28,600,676` bytes (~27.3 MiB), built `2026-12-29 08:13:13 UTC` |
| **Android Static Regression** | `grep` scan across `ui/` | **PASSED** | **0** remaining `.height(48.dp)` buttons (39 replaced with `.heightIn(min = 48.dp)`); **0** `IconButton` `< 48.dp`; **0** stray hardcoded `Color(0xFF082F49/E0F2FE/0369A1/EEF2FF/3730A3/FFEDD5/C2410C)` |
| **Web Static Regression** | `grep` scan across `src/components/` | **PASSED** | Final `min-h-7 min-w-7` in `BillingCounterModule.tsx:610` fixed (48 total icon controls upgraded to `44×44px` mobile / `32×32px` desktop) |
| **Pure Unit Test Suites (6 files)** | `node --experimental-strip-types --import <ts-alias-hook> --test ...` | **45 / 45 PASSED** | `0` failed, `4,234 ms`: `environment-isolation`, `rbac-and-notifications`, `nfc-attendance`, `notifications-system`, `sections-customization`, `voice-and-enrollment` |

## Blocked / Not Executed in This Environment
| Check | Exact Blocker |
| --- | --- |
| `tsc --noEmit` & `next build` | `node_modules` is not installed in this container |
| 4 `server-only` unit suites (`security-and-regressions`, `super-admin-and-impersonation`, `full-stack-audit-regressions`, `developer-control-plane`) | Require `server-only` package from `node_modules` |
| Live browser responsive/a11y tests & screenshots | `node_modules` absent (no running Next.js server / Playwright) |
| Android multi-device emulator/TalkBack/font-scale tests & screenshots | No Android Emulator or ADB available in this container |
| Live Supabase CRUD / RLS smoke tests | No live Supabase credentials/instance reachable |
| Release-signed APK / AAB | Release keystore env vars are not configured; only debug-signed APK built |
