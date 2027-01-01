# Realtime propagation (web/backend)

## Mechanism

There is no always-on server in this deployment (Next.js serverless on
Amplify + Supabase/Postgres + R2/S3), so SSE/WebSocket would need a new
hosted service. FCM push exists for notifications but is permission-gated
and is not a data-sync channel. The free, reliable mechanism is short
**version-checked polling**:

- `GET /api/uat/erp?collection=version&schoolId=...` returns a hash of
  max `updated_at` + exact row counts for `erp_records`, `school_content`,
  `school_settings`, `fee_invoices`, `fee_payment_submissions`
  (`Cache-Control: no-store`, timestamps/counts only).
- Clients probe that endpoint and refetch their audience payload only when
  the version changed. Focus/visibility/online events probe immediately.
- After a user's own save, the client invalidates its snapshot ETag cache
  and refetches authoritatively (settings saves return the authoritative
  resolved settings and then refetch `collection=settings`).
- Public settings/overview/offers responses use ETag +
  `public, no-cache, must-revalidate` (no stale-while-revalidate), the
  homepage is `force-dynamic`, and logo/media URLs are versioned by
  storage key/revision so a replaced logo busts browser/CDN caches.
- Settings saves carry `settingsRevision`; a stale editor gets HTTP 409
  with the authoritative settings instead of silently overwriting.
  ERP records keep their existing `baseRevisions` CAS.

## Exact latency (not instant push)

- Visible staff/teacher/admin tabs: within ~10 s of another save.
- Visible public website and student portal: within ~15 s.
- Hidden tabs: on focus/visibility/online.
- The saver sees authoritative server state immediately after saving.
- Notifications keep their existing 30 s poll + FCM foreground refresh.
- Billing-settings, website-builder and other unsaved form state refresh
  via a three-way merge (last authoritative / local / incoming): fields
  the user edited survive a poll, untouched fields take the new values,
  and a notice flags a conflicting remote update. Open edit dialogs close
  when their record was deleted elsewhere and flag dirty drafts when it
  changed; selections fall back instead of pointing at deleted records.

Constants live in `src/lib/sync/realtime.ts`; module-level fee data uses
`useVersionSyncRefresh` (`src/lib/sync/useVersionSync.ts`).
