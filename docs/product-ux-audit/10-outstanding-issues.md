# 10 — Outstanding Issues

| Item | Reason Unresolved | Recommended Next Step |
| --- | --- | --- |
| Next.js `tsc --noEmit`, `next build`, and browser E2E checks | `node_modules` is not installed in this build container | Run `npm install && npm run lint && npm run build` in local dev or CI |
| 4 `server-only` Node test suites (`security-and-regressions`, `super-admin-and-impersonation`, `full-stack-audit-regressions`, `developer-control-plane`) | Require the `server-only` package from `node_modules` | Run `npm test` after `npm install` |
| Android multi-device screenshots & TalkBack/font-scale runtime verification | No Android Emulator or ADB in this container | Install `.build-outputs/app-debug.apk` on compact, standard, and tablet devices |
| Live Supabase RLS / CRUD verification | No live Supabase credentials/instance reachable from this container | Run smoke tests against the UAT Supabase project |
| Release-signed Android APK / AAB | Release keystore env vars are not provisioned in this container | Run `.github/workflows/build-android-apk.yml` with keystore secrets |
