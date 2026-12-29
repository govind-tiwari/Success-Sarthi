# 05 — Cross-Platform Design System Documentation

## Brand & Semantic Colors
| Token Role | Hex | Web Usage | Android Token (`Theme.kt`) |
| --- | --- | --- | --- |
| Primary Navy | `#0F2942` | Headers, primary buttons, active nav | `SarthiColors.Navy` |
| Deep Navy | `#091A2B` | Dark surfaces | `SarthiColors.NavyDeep` |
| Brand Gold | `#C99A32` | Highlights & accents | `SarthiColors.Gold` |
| Gold Soft / Dark | `#FDF6E7` / `#8C6616` | Accent badges | `SarthiColors.GoldSoft` / `GoldDark` |
| Canvas | `#F8F9FA` | App background | `SarthiColors.Canvas` |
| Surface White / Subtle | `#FFFFFF` / `#F1F5F9` | Cards & subtle fills | `SarthiColors.SurfaceWhite` / `SurfaceSubtle` |
| Ink / Muted / Subtle | `#0F172A` / `#475569` / `#64748B` | Text hierarchy | `SarthiColors.Ink` / `InkMuted` / `InkSubtle` |
| Border | `#E2E8F0` | Dividers & card strokes | `SarthiColors.Border` |
| Success | `#ECFDF5` / `#065F46` | Present, Paid, Healthy | `SarthiColors.SuccessBg` / `SuccessText` |
| Warning | `#FFFBEB` / `#92400E` | Late, Pending | `SarthiColors.WarningBg` / `WarningText` |
| Warning Alt (Grade D) | `#FFEDD5` / `#C2410C` | Low-pass grade indicator | `SarthiColors.WarningAltBg` / `WarningAltText` *(added)* |
| Danger | `#FFF1F2` / `#9F1239` | Errors, Rejected, Destructive | `SarthiColors.DangerBg` / `DangerText` |
| Info (Tap-Out / Grade B / Event) | `#E0F2FE` / `#0369A1` | Neutral-positive status | `SarthiColors.InfoBg` / `InfoText` *(added)* |
| Coaching Stream | `#EEF2FF` / `#3730A3` | Coaching badges & chips | `SarthiColors.CoachingBg` / `CoachingText` *(added)* |
| Developer Console On-Accent | `#082F49` | High-contrast label on `#38BDF8` | `DevPalette.OnAccent` *(added)* |

## Typography Hierarchy
- **Display / Headings:** `Fraunces` (bundled locally on Android as `res/font/fraunces.ttf`).
- **UI & Body:** `Plus Jakarta Sans` (`res/font/plus_jakarta_sans.ttf`).
- **IDs, Codes & Tabular KPIs:** `JetBrains Mono` (`res/font/jetbrains_mono.ttf`).
- **Scaling:** All Android text uses `sp` to honor system font scaling; all buttons use `heightIn(min = 48.dp)` to grow cleanly instead of clipping.

## Interactive Sizing & Spacing Rules
- **Minimum Touch Targets:**
  - **Android:** `48.dp × 48.dp` on all `IconButton`, clickable `Surface`, and action controls. Never apply `.size(< 48.dp)` to interactive containers.
  - **Web:** `44px × 44px` on mobile (`min-h-[44px] min-w-[44px]`), allowing compact `32px × 32px` (`sm:min-h-8 sm:min-w-8`) on desktop pointer layouts.
- **Image Fitting:**
  - Logos & crests: `contain` / `ContentScale.Fit`.
  - Student portrait ID photos: `aspectRatio(3f / 4f)` with `cover` / `ContentScale.Crop`.
  - Campus/card feature photos: `aspectRatio(16f / 9f)` with `cover` / `ContentScale.Crop`.
- **Responsive Grid Progression (Web):** `1–2 cols (mobile)` → `2–3 cols (sm/md tablet)` → `4–6 cols (lg laptop)` → `8 cols (xl wide desktop)`.
- **Platform Patterns:** Web uses sidebar + horizontal-scroll tables + modal dialogs; Android uses M3 `Scaffold`, bottom `NavigationBar`, scrollable `AlertDialog`s, and `FlowRow` wrapping.
