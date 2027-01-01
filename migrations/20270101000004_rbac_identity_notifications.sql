-- Generated from supabase/migrations/0004_rbac_identity_notifications.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0004
-- RBAC hardening (Admin + Staff default), separate approval status,
-- multi-provider auth identity linking, account audit history,
-- Resend/FCM notification outbox, and FCM push token storage.
-- SAFE TO RERUN — contains NO DROP TABLE, TRUNCATE, or destructive DELETE.
-- =============================================================================

-- 1. Extend user_profiles with 'staff' role, separate approval_status, and admin protection
alter table public.user_profiles
  drop constraint if exists user_profiles_role_check;

alter table public.user_profiles
  add constraint user_profiles_role_check check (
    role in ('admin', 'staff', 'office_staff', 'teacher', 'student_parent', 'visitor')
  );

alter table public.user_profiles
  alter column role set default 'staff';

alter table public.user_profiles
  add column if not exists approval_status text not null default 'approved'
    check (approval_status in ('pending_review', 'approved', 'suspended')),
  add column if not exists is_protected_admin boolean not null default false,
  add column if not exists first_login_at timestamptz not null default now(),
  add column if not exists auth_methods jsonb not null default '[]'::jsonb;

-- Backfill first_login_at for any pre-existing rows
update public.user_profiles
  set first_login_at = coalesce(created_at, now())
  where first_login_at is null;

-- 2. Unified Auth Identities (one internal user_id across OAuth, email/password, etc.)
create table if not exists public.user_auth_identities (
  id text primary key default ('idn_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null default 'success-sarthi',
  user_id text not null,
  provider text not null check (provider in ('firebase', 'supabase', 'cognito', 'email_password', 'local')),
  provider_subject text not null,
  email text,
  email_verified boolean not null default false,
  linked_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  unique (school_id, provider, provider_subject),
  foreign key (school_id, user_id) references public.user_profiles (school_id, user_id) on delete cascade
);

create index if not exists idx_user_identities_email
  on public.user_auth_identities (school_id, lower(email));

alter table public.user_auth_identities enable row level security;

drop policy if exists "admin_or_self_read_identities" on public.user_auth_identities;
create policy "admin_or_self_read_identities" on public.user_auth_identities
  for select using (
    public.current_app_role() = 'admin' or user_id = coalesce((select auth.uid()), '')
  );

-- 3. Immutable Account & Role Audit Logs (never stores passwords, tokens, or secrets)
create table if not exists public.account_audit_logs (
  id text primary key default ('aac_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null default 'success-sarthi',
  actor_uid text not null,
  actor_email text,
  target_uid text not null,
  target_email text,
  action text not null check (action in (
    'user_created',
    'first_authenticated',
    'login_succeeded',
    'role_assigned',
    'role_changed',
    'access_status_changed',
    'identity_linked',
    'admin_action'
  )),
  previous_value jsonb not null default '{}'::jsonb,
  new_value jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_account_audit_school_created
  on public.account_audit_logs (school_id, created_at desc);

alter table public.account_audit_logs enable row level security;

drop policy if exists "admin_read_account_audit" on public.account_audit_logs;
create policy "admin_read_account_audit" on public.account_audit_logs
  for select using (public.current_app_role() = 'admin');

-- 4. Database-backed Notification Outbox (Resend email + FCM push with deduplication & retry)
create table if not exists public.notification_outbox (
  id text primary key default ('ntf_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null default 'success-sarthi',
  dedupe_key text not null unique,
  channel text not null check (channel in ('email_resend', 'push_fcm')),
  event_type text not null,
  recipient text not null,
  subject text not null default '',
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped_unconfigured')),
  attempts integer not null default 0,
  last_error text,
  provider_message_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_notification_outbox_status
  on public.notification_outbox (school_id, status, created_at desc);

drop trigger if exists trg_notification_outbox_updated on public.notification_outbox;
create trigger trg_notification_outbox_updated
  before update on public.notification_outbox
  for each row execute function public.set_updated_at();

alter table public.notification_outbox enable row level security;

drop policy if exists "admin_read_notifications" on public.notification_outbox;
create policy "admin_read_notifications" on public.notification_outbox
  for select using (public.current_app_role() = 'admin');

-- 5. FCM Push Token Storage (bound to verified internal user_id)
create table if not exists public.fcm_tokens (
  id text primary key default ('fcm_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null default 'success-sarthi',
  user_id text not null,
  token text not null unique,
  platform text not null default 'web',
  enabled boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (school_id, user_id) references public.user_profiles (school_id, user_id) on delete cascade
);

alter table public.fcm_tokens enable row level security;

drop policy if exists "admin_or_self_read_fcm" on public.fcm_tokens;
create policy "admin_or_self_read_fcm" on public.fcm_tokens
  for select using (
    public.current_app_role() = 'admin' or user_id = coalesce((select auth.uid()), '')
  );

-- 6. Tighten user_profiles RLS so users can NEVER self-promote to admin
drop policy if exists "auth_upsert_own_profile" on public.user_profiles;
drop policy if exists "admin_manage_user_profiles" on public.user_profiles;
create policy "admin_manage_user_profiles" on public.user_profiles
  for all using (public.current_app_role() = 'admin')
  with check (public.current_app_role() = 'admin');

-- 7. Harden upsert_user_profile RPC:
--    - Default role for new users is ALWAYS 'staff' unless caller passes trusted server-resolved admin
--    - Preserves existing role & never demotes a protected admin
create or replace function public.upsert_user_profile(
  p_school_id text,
  p_user_id text,
  p_email text,
  p_display_name text,
  p_email_verified boolean,
  p_role text,
  p_auth_provider text,
  p_is_sign_in boolean default true
)
returns public.user_profiles
language plpgsql
security definer
as $$
declare
  v_row public.user_profiles;
  v_safe_role text;
  v_is_protected boolean;
begin
  v_safe_role := case
    when lower(coalesce(p_role, '')) = 'admin' then 'admin'
    when lower(coalesce(p_role, '')) in ('office_staff', 'teacher', 'student_parent', 'visitor') then lower(p_role)
    else 'staff'
  end;
  v_is_protected := (
    lower(coalesce(p_email, '')) = 'govindtiwari1998@gmail.com'
    and coalesce(p_email_verified, false)
  );

  insert into public.user_profiles (
    school_id, user_id, email, display_name, email_verified, role,
    auth_provider, approval_status, is_protected_admin, login_count,
    first_login_at, last_login_at, auth_methods
  )
  values (
    p_school_id, p_user_id, p_email, coalesce(p_display_name, ''), coalesce(p_email_verified, false),
    v_safe_role, coalesce(p_auth_provider, 'firebase'), 'approved', v_is_protected,
    case when p_is_sign_in then 1 else 0 end,
    now(), now(),
    jsonb_build_array(coalesce(p_auth_provider, 'firebase'))
  )
  on conflict (school_id, user_id) do update set
    email = excluded.email,
    display_name = case
      when excluded.display_name <> '' then excluded.display_name
      else public.user_profiles.display_name
    end,
    email_verified = public.user_profiles.email_verified or excluded.email_verified,
    -- Never let repeated logins demote a protected admin or overwrite admin-assigned roles
    role = case
      when public.user_profiles.is_protected_admin then 'admin'
      else public.user_profiles.role
    end,
    is_protected_admin = public.user_profiles.is_protected_admin or excluded.is_protected_admin,
    auth_provider = excluded.auth_provider,
    auth_methods = case
      when public.user_profiles.auth_methods ? excluded.auth_provider then public.user_profiles.auth_methods
      else public.user_profiles.auth_methods || jsonb_build_array(excluded.auth_provider)
    end,
    login_count = public.user_profiles.login_count + case when p_is_sign_in then 1 else 0 end,
    last_login_at = case when p_is_sign_in then now() else public.user_profiles.last_login_at end,
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;
