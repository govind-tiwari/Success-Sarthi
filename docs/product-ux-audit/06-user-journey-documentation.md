# 06 — User Journey Documentation

| Journey | Original Friction | Improved Behavior |
| --- | --- | --- |
| **Student / Parent Sign-In & Password Reset (Web)** | Close button and 4 password-visibility toggles were `28px × 28px`, causing frequent mis-taps on phones and tight padding next to password text | All 5 controls are `44×44px` on mobile (`32×32px` on `sm+`) with `pr-12 sm:pr-10` on inputs |
| **Mobile Portal Navigation & Alerts (Web)** | Drawer toggle (`36px`), drawer close (un-sized), auth-error dismiss (`28px`), notification header actions (`28px`), PWA dismiss (`28px`), and failed-upload dismiss (un-sized) were difficult to hit on phones | All upgraded to `44×44px` mobile touch targets with clear hover/focus states |
| **ERP Data Entry & Attendance Review (Tablet/Web)** | 4/5/6-column form and KPI rows cramped inputs at `640px`, and the 8-column Super Admin health strip cramped laptops | Grids now progress smoothly across `sm`, `md`, `lg`, and `xl` breakpoints |
| **Developer Control Plane on Mobile (Web & Android)** | `Applied Migrations` table overflowed horizontally on Web; `PK` badges were `9px`; Android `DevBanner` close button was `24.dp`; 3 dialogs lacked scroll | Web table uses `overflow-auto` and `10px` badges; Android `DevBanner` uses full `48.dp` `IconButton` and dialogs scroll cleanly |
| **Student/Staff Lists & Academic Cards (Android)** | Long names pushed `Coaching` pills off-screen; `Classes & Class Teachers` header squeezed `Add Class`; wrapped academic pills collided with dates; 39 buttons clipped at high font scales | All buttons expand via `heightIn(min = 48.dp)`; names and headers use `weight(1f)`; academic card pills wrap in `FlowRow` |
| **Public Campus Discovery (Android)** | `CampusCatalogCard` image height was fixed at `132.dp`, varying crop proportions across devices | Image box now uses responsive `aspectRatio(16f / 9f)` |
