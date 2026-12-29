# 03 — Android Device Compatibility Report

## Root-Cause Diagnosis: Why Layouts Broke on Certain Phones
Rather than per-device margin hacks, static analysis across all 12 screens and 4 shared UI component files uncovered **4 systemic root causes** explaining why screens look fine on a standard `412dp` / `1.0x` font-scale phone yet clip or overlap on compact (`320–360dp`), short-height, or accessibility font-scaled (`1.15x–2.0x`) Android devices:

1. **Rigid Button Heights (39 instances across 8 files):**
   - Buttons used `Modifier.height(48.dp)`. On narrow phones or increased system font scale, Material 3 labels wrap onto 2 lines and clip vertically.
   - **Root Fix:** Replaced every instance with `Modifier.heightIn(min = 48.dp)` so touch targets remain at least `48.dp` while expanding naturally for wrapped or scaled text.
2. **Unweighted Text Beside Badges/Buttons in Horizontal `Row`s:**
   - Student names next to the `Coaching` pill (`StaffPeopleModule.kt:783`), guardian names next to the `Coaching` pill (`StudentPortalScreen.kt:447`), the `Classes & Class Teachers` header next to `Add Class` (`StaffPeopleModule.kt:995`), and status pills next to dates (`StudentPortalScreen.kt:973`) lacked `weight(1f)` or `FlowRow` wrapping.
   - **Root Fix:** Added `Modifier.weight(1f, fill = false)` / `Modifier.weight(1f)` and converted the academic card header pills to `FlowRow`.
3. **Unscrollable Multi-Field `AlertDialog` Bodies:**
   - `Start Impersonation`, `Step-Up Verification`, and `ConfigEditorDialog` (6 stacked inputs/chips/checkboxes) used non-scrolling `Column` bodies inside `AlertDialog`, pushing actions off-screen on compact devices, landscape mode, or when the soft keyboard opens.
   - **Root Fix:** Added `Modifier.verticalScroll(rememberScrollState())` and weighted checkbox pairs (`Secret (masked)` / `Restart`).
4. **Fixed Image Container Height on Responsive Cards:**
   - `CampusCatalogCard` (`PublicHomeScreen.kt:974`) used a rigid `.height(132.dp)` box instead of an intrinsic aspect ratio.
   - **Root Fix:** Switched to `.aspectRatio(16f / 9f)` so card images preserve consistent framing across densities and widths.

## Verified System Integration Baseline
- **Edge-to-Edge & Insets:** `Scaffold` screens handle `statusBars`, `navigationBars`, and `imePadding()` across `AuthScreens.kt`, `PublicHomeScreen.kt`, `StaffErpScreen.kt`, `DeveloperControlPlaneScreen.kt`, `NfcReaderScreen.kt`, and `StudentPortalScreen.kt`.
- **Touch Targets:** Zero remaining `IconButton` modifiers smaller than `48.dp` (`DevBanner` `size(24.dp)` fixed).
- **Back Navigation:** Global `BackHandler` in `MainActivity.kt` handles sub-screens (`NFC_READER`, `VIRTUAL_CARD`, voluntary password reset) before returning home.
- **Image Fitting:** Portrait thumbnails use `aspectRatio(3f / 4f)` (`StudentPortalScreen.kt`, `StaffPeopleModule.kt`, `AttendanceReportSection.kt`); logos use `ContentScale.Fit`; campus banners use `ContentScale.Crop` with `aspectRatio(16f / 9f)`.

## Verification Limitation
- **Emulator / Physical Devices:** No Android Emulator or ADB is available in this build environment. Runtime verification across compact (`320dp`), standard (`412dp`), tablet (`840dp+`), and `1.3x–2.0x` font-scale devices should be performed after downloading `.build-outputs/app-debug.apk`.
