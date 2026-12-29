# 11 — Future Opportunities

1. **Android Dark Theme (`Theme.kt`):** Add a `darkColorScheme` paired with `isSystemInDarkTheme()` for the main ERP and Student Portal so all surfaces match the dark Developer Console aesthetic.
2. **Legacy File & Asset Hygiene:** Once verified unused in database seed records, remove legacy Vite files (`index.html`, `vite.config.ts`, `src/main.tsx`, `nextjs-pwa-blueprint/next.config.mjs`) and duplicate `.jpg` originals beside `.webp` assets in `public/assets/images/`.
3. **Adaptive Tablet Rail on Android:** Upgrade compact bottom `NavigationBar` to `NavigationRail` on `Expanded` (`>= 840.dp`) window width classes.
4. **Automated Visual & Accessibility CI:** Add Playwright viewport + axe-core checks in GitHub Actions for Web and Robolectric/Compose semantics checks for Android.
5. **Short Navigation Labels on Compact Phones:** Consider reviewing `StudentPortalScreen` `"Attendance"` bottom bar label at `2.0x` font scaling on `320dp` devices.
