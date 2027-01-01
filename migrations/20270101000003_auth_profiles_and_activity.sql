-- Generated from supabase/migrations/0003_auth_profiles_and_activity.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive Migration 0003
-- Unified User Profiles (Firebase / Supabase / AWS Cognito auth mirror)
-- and User Activity Logs so auth identity and every ERP action/event
-- are stored consistently in the main PostgreSQL database.
-- =============================================================================

-- Expand erp_records allowed collections to include 'users' and 'activity_logs'
alter table public.erp_records
  drop constraint if exists erp_records_collection_check;

alter table public.erp_records
  add constraint erp_records_collection_check check (collection in (
    'settings', 'content', 'classes', 'students', 'staff',
    'admissions', 'readers', 'attendance', 'inventory',
    'bills', 'notices', 'academics', 'holidays', 'audit_logs',
    'users', 'activity_logs'
  ));

-- 1. Unified User Profiles (mirrored from Firebase Auth, Supabase Auth, or Cognito)
create table if not exists public.user_profiles (
  school_id text not null default 'success-sarthi',
  user_id text not null,
  email text,
  display_name text not null default '',
  email_verified boolean not null default false,
  role text not null default 'student_parent' check (role in ('admin', 'office_staff', 'teacher', 'student_parent', 'visitor')),
  auth_provider text not null default 'firebase' check (auth_provider in ('firebase', 'supabase', 'cognito', 'local')),
  login_count integer not null default 1,
  last_login_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (school_id, user_id)
);

create index if not exists idx_user_profiles_email on public.user_profiles (school_id, lower(email));

create or replace trigger trg_user_profiles_updated
  before update on public.user_profiles
  for each row execute function public.set_updated_at();

alter table public.user_profiles enable row level security;

create policy "admin_read_user_profiles" on public.user_profiles
  for select using (
    public.current_app_role() = 'admin' or user_id = coalesce((select auth.uid()), '')
  );

create policy "auth_upsert_own_profile" on public.user_profiles
  for all using (
    public.current_app_role() = 'admin' or user_id = coalesce((select auth.uid()), '')
  )
  with check (
    public.current_app_role() = 'admin' or user_id = coalesce((select auth.uid()), '')
  );

-- 2. Append-only User Activity Logs (sign-ins, module views, clicks, CRUD events)
create table if not exists public.user_activity_logs (
  id text primary key default ('act_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null default 'success-sarthi',
  actor_uid text not null,
  actor_email text,
  actor_name text not null,
  actor_role text not null default 'visitor',
  auth_provider text not null default 'firebase',
  event_type text not null,
  module_key text default '',
  action text not null,
  entity_type text not null default 'app',
  entity_id text not null default '',
  reason text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_school_created
  on public.user_activity_logs (school_id, created_at desc);

alter table public.user_activity_logs enable row level security;

create policy "admin_read_activity_logs" on public.user_activity_logs
  for select using (public.current_app_role() = 'admin');

create policy "auth_insert_activity_logs" on public.user_activity_logs
  for insert with check (public.current_jwt_role() = 'authenticated');

-- 3. Atomic user profile upsert helper (preserves created_at and increments login_count)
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
begin
  insert into public.user_profiles (
    school_id, user_id, email, display_name, email_verified, role, auth_provider, login_count, last_login_at
  )
  values (
    p_school_id, p_user_id, p_email, coalesce(p_display_name, ''), coalesce(p_email_verified, false),
    coalesce(p_role, 'student_parent'), coalesce(p_auth_provider, 'firebase'),
    case when p_is_sign_in then 1 else 0 end,
    now()
  )
  on conflict (school_id, user_id) do update set
    email = excluded.email,
    display_name = excluded.display_name,
    email_verified = excluded.email_verified,
    role = excluded.role,
    auth_provider = excluded.auth_provider,
    login_count = public.user_profiles.login_count + case when p_is_sign_in then 1 else 0 end,
    last_login_at = case when p_is_sign_in then now() else public.user_profiles.last_login_at end,
    updated_at = now()
  returning * into v_row;

  return v_row;
end;
$$;
