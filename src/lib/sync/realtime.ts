/**
 * Realtime propagation policy (free architecture).
 *
 * There is no always-on server in this deployment (Next.js serverless on
 * Amplify + Supabase/Postgres + R2), so true push (SSE/WebSocket) would
 * need a new hosted service. FCM Web Push already exists for notifications
 * but is permission-gated and not a data-sync channel. The free,
 * reliable mechanism is therefore short version-checked polling:
 *
 * - A cheap `collection=version` probe (max updated_at + row counts)
 *   runs on the intervals below while the tab is visible.
 * - Only when the version changes does the client refetch the
 *   authoritative snapshot/overview (ETag-conditional for staff).
 * - Focus / visibility-return / online triggers an immediate probe
 *   (2s cooldown), so returning to a tab syncs right away.
 * - The saver's own client refetches authoritatively immediately after
 *   a successful save; it never trusts its optimistic copy as final.
 *
 * Exact latency (do not claim "instant"): a change made elsewhere is
 * visible in an already-open, visible tab within one poll interval plus
 * one version request plus one refetch — staff/teacher/admin <= ~10s,
 * public/student <= ~15s, typically half that. A hidden tab does not
 * poll; it syncs on the first focus/visibility/online event after it
 * becomes visible again. The saver's own tab is authoritative as soon
 * as its post-save refetch returns.
 */
export const STAFF_VERSION_POLL_MS = 10_000;
export const PUBLIC_VERSION_POLL_MS = 15_000;
export const STUDENT_VERSION_POLL_MS = 15_000;
export const SYNC_FOCUS_COOLDOWN_MS = 2_000;
export const OWN_SAVE_REFETCH_DEBOUNCE_MS = 300;

export interface SyncVersion {
  version: string;
  erpUpdatedAt?: string | null;
  contentUpdatedAt?: string | null;
  settingsUpdatedAt?: string | null;
  feesUpdatedAt?: string | null;
}

/** True when a probe result differs from the last seen version. */
export function syncVersionChanged(
  previous: string | null | undefined,
  next: string | null | undefined
): boolean {
  if (!next) return false;
  if (!previous) return true;
  return previous !== next;
}

export const REALTIME_LATENCY_STATEMENT =
  'Not instant push: visible staff tabs sync within ~10s, public/student within ~15s (version probe + refetch), hidden tabs sync on focus/visibility/online, and the saver refetches authoritatively immediately after saving.';
