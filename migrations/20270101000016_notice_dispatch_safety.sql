-- Generated from supabase/migrations/0016_notice_dispatch_safety.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0016
-- Notice dispatch / outbox claim safety + snapshot bound support indexes.
--
-- Phase 4 code does NOT require this migration: outbox claiming reuses
-- attempts + next_retry_at as a CAS lease, and scheduled-notice dispatch
-- state lives in erp_records.data jsonb. This migration only adds explicit
-- claim columns and indexes for a future processing-status design and for
-- database-side snapshot bounds. It has NOT been run against production.
--
-- Rollback: drop the two indexes and the claim_token / claim_expires_at
-- columns. No data-bearing column is removed by rolling back code alone.
-- SAFE TO RERUN — no DROP TABLE, TRUNCATE or destructive DELETE.
-- =============================================================================

do $$
begin
  if to_regclass('public.notification_outbox') is not null then
    alter table public.notification_outbox
      add column if not exists claim_token text,
      add column if not exists claim_expires_at timestamptz;
  end if;
end $$;

-- Leased outbox claim lookup (future explicit-claim design).
create index if not exists idx_notification_outbox_claim
  on public.notification_outbox (school_id, channel, status, claim_expires_at)
  where status in ('pending', 'failed');

-- Scheduled/recoverable notice scan support.
create index if not exists idx_erp_notices_dispatch_state
  on public.erp_records (school_id, (data->>'status'), (data->>'dispatchState'))
  where collection = 'notices';

-- Database-side snapshot bounds: newest-first per capped collection.
-- (General school/collection/updated_at index already exists from 0006;
-- these partial indexes keep capped-collection scans small.)
create index if not exists idx_erp_attendance_recent
  on public.erp_records (school_id, updated_at desc, id)
  where collection = 'attendance';

create index if not exists idx_erp_audit_recent
  on public.erp_records (school_id, updated_at desc, id)
  where collection = 'audit_logs';

create index if not exists idx_erp_bills_recent
  on public.erp_records (school_id, updated_at desc, id)
  where collection = 'bills';
