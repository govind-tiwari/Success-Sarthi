-- Generated from supabase/migrations/0007_fcm_and_in_app_notifications.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0007
-- Application-wide Firebase Cloud Messaging (FCM) tokens for ALL roles
-- (staff + student/parent logins), persistent in-app notification centre,
-- and enhanced notification_outbox retry scheduling.
-- SAFE TO RERUN — contains NO DROP TABLE, TRUNCATE, or destructive DELETE.
-- =============================================================================

-- 1. Extend public.fcm_tokens to support both staff (user_profiles) and
--    student/parent sessions (student_credentials / erp_records).
alter table public.fcm_tokens
  drop constraint if exists fcm_tokens_school_id_user_id_fkey;

alter table public.fcm_tokens
  add column if not exists owner_type text not null default 'staff'
    check (owner_type in ('staff', 'student')),
  add column if not exists owner_id text,
  add column if not exists device_id text,
  add column if not exists app_version text,
  add column if not exists invalidated_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- Backfill owner_id from user_id for any pre-existing staff tokens
update public.fcm_tokens
  set owner_id = user_id
  where owner_id is null;

alter table public.fcm_tokens
  alter column owner_id set not null;

-- Keep user_id populated for backward compatibility with older queries
create index if not exists idx_fcm_tokens_owner_enabled
  on public.fcm_tokens (school_id, owner_type, owner_id, enabled)
  where enabled = true;

create index if not exists idx_fcm_tokens_school_user_enabled
  on public.fcm_tokens (school_id, user_id, enabled)
  where enabled = true;

drop trigger if exists trg_fcm_tokens_updated on public.fcm_tokens;
create trigger trg_fcm_tokens_updated
  before update on public.fcm_tokens
  for each row execute function public.set_updated_at();

-- Tighten RLS: staff read own tokens; admins read school tokens (service_role bypasses)
drop policy if exists "admin_or_self_read_fcm" on public.fcm_tokens;
create policy "admin_or_self_read_fcm" on public.fcm_tokens
  for select using (
    public.current_app_role() in ('owner', 'admin')
    or (owner_type = 'staff' and owner_id = coalesce((select auth.uid()), ''))
  );

-- 2. Persistent In-App Notification Centre (cross-device, paginated, role-scoped)
create table if not exists public.in_app_notifications (
  id text primary key default ('inapp_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null default 'success-sarthi',
  dedupe_key text not null unique,
  event_type text not null,
  category text not null check (
    category in (
      'attendance',
      'academics',
      'marks',
      'notices',
      'admissions',
      'billing',
      'users',
      'staff',
      'holidays',
      'settings',
      'security',
      'system'
    )
  ),
  recipient_type text not null check (recipient_type in ('staff', 'student')),
  recipient_id text not null,
  recipient_role text not null default 'parent',
  actor_id text,
  actor_name text,
  title text not null,
  body text not null,
  priority text not null default 'normal' check (priority in ('normal', 'high')),
  data jsonb not null default '{}'::jsonb,
  action_route text not null default 'overview',
  is_read boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_in_app_notifs_recipient_created
  on public.in_app_notifications (school_id, recipient_type, recipient_id, created_at desc);

create index if not exists idx_in_app_notifs_recipient_unread
  on public.in_app_notifications (school_id, recipient_type, recipient_id, is_read, created_at desc)
  where is_read = false;

create index if not exists idx_in_app_notifs_recipient_category
  on public.in_app_notifications (school_id, recipient_type, recipient_id, category, created_at desc);

alter table public.in_app_notifications enable row level security;

drop policy if exists "recipient_or_admin_read_in_app_notifications" on public.in_app_notifications;
create policy "recipient_or_admin_read_in_app_notifications" on public.in_app_notifications
  for select using (
    public.current_app_role() in ('owner', 'admin')
    or (recipient_type = 'staff' and recipient_id = coalesce((select auth.uid()), ''))
  );

drop policy if exists "recipient_update_own_in_app_notifications" on public.in_app_notifications;
create policy "recipient_update_own_in_app_notifications" on public.in_app_notifications
  for update using (
    recipient_type = 'staff' and recipient_id = coalesce((select auth.uid()), '')
  )
  with check (
    recipient_type = 'staff' and recipient_id = coalesce((select auth.uid()), '')
  );

-- 3. Enhance notification_outbox with retry scheduling & linkage metadata
alter table public.notification_outbox
  add column if not exists max_attempts integer not null default 3,
  add column if not exists next_retry_at timestamptz,
  add column if not exists target_token_id text,
  add column if not exists related_notification_id text;

create index if not exists idx_notification_outbox_retry
  on public.notification_outbox (school_id, channel, status, next_retry_at)
  where status in ('pending', 'failed');
