-- Generated from supabase/migrations/0009_super_admin_and_impersonation.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0009
-- 1. Expands user_profiles_role_check to include 'super_admin'.
-- 2. Provisions verified govindtiwari1998@gmail.com to role='super_admin',
--    approval_status='approved', is_protected_admin=true.
-- 3. Updates upsert_user_profile RPC (preserving search_path and service_role
--    execute-only permissions) so verified primary super admin resolves to
--    'super_admin' and client p_role can NEVER grant 'super_admin'.
-- 4. Creates server-only impersonation_sessions & impersonation_audit_logs
--    tables with RLS enabled and NO client policies.
-- SAFE TO RERUN — contains NO DROP TABLE, TRUNCATE, or destructive DELETE.
-- =============================================================================

-- 1. Expand user_profiles role check to include 'super_admin'
alter table public.user_profiles
  drop constraint if exists user_profiles_role_check;

alter table public.user_profiles
  add constraint user_profiles_role_check check (
    role in (
      'super_admin',
      'owner', 'executive', 'staff', 'teacher', 'parent',
      'admin', 'office_staff', 'student_parent', 'visitor'
    )
  );

-- 2. Provision verified primary platform Super Admin
update public.user_profiles
  set
    role = 'super_admin',
    approval_status = 'approved',
    is_protected_admin = true,
    updated_at = now()
  where lower(coalesce(email, '')) = 'govindtiwari1998@gmail.com'
    and email_verified = true;

-- 3. Harden upsert_user_profile RPC for 'super_admin'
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
set search_path = public, pg_temp
as $$
declare
  v_row public.user_profiles;
  v_is_primary_super_admin boolean;
  v_initial_role text;
  v_initial_approval text;
begin
  v_is_primary_super_admin := (
    lower(coalesce(p_email, '')) = 'govindtiwari1998@gmail.com'
    and coalesce(p_email_verified, false)
  );

  if v_is_primary_super_admin then
    v_initial_role := 'super_admin';
    v_initial_approval := 'approved';
  else
    -- Client-submitted p_role can NEVER grant 'super_admin'
    v_initial_role := case
      when lower(coalesce(p_role, '')) in ('owner', 'admin', 'executive', 'staff', 'teacher', 'parent') then lower(p_role)
      else 'parent'
    end;
    v_initial_approval := 'pending_review';
  end if;

  insert into public.user_profiles (
    school_id, user_id, email, display_name, email_verified, role,
    auth_provider, approval_status, is_protected_admin, login_count,
    first_login_at, last_login_at, auth_methods
  )
  values (
    p_school_id, p_user_id, p_email, coalesce(p_display_name, ''), coalesce(p_email_verified, false),
    v_initial_role, coalesce(p_auth_provider, 'firebase'), v_initial_approval, v_is_primary_super_admin,
    case when p_is_sign_in then 1 else 0 end,
    now(), now(),
    jsonb_build_array(coalesce(p_auth_provider, 'firebase'))
  )
  on conflict (school_id, user_id) do update set
    email = excluded.email,
    display_name = case when excluded.display_name <> '' then excluded.display_name else public.user_profiles.display_name end,
    email_verified = public.user_profiles.email_verified or excluded.email_verified,
    role = case
      when v_is_primary_super_admin or (public.user_profiles.is_protected_admin and public.user_profiles.role = 'super_admin') then 'super_admin'
      when public.user_profiles.is_protected_admin then 'owner'
      else public.user_profiles.role
    end,
    approval_status = case
      when public.user_profiles.is_protected_admin or excluded.is_protected_admin then 'approved'
      else public.user_profiles.approval_status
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

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'upsert_user_profile'
  loop
    execute format('alter function %s set search_path = public, pg_temp', r.sig);
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;

-- 4. Server-only Impersonation Sessions (revocation-checked on every request)
create table if not exists public.impersonation_sessions (
  id text primary key default ('imp_' || encode(gen_random_bytes(8), 'hex')),
  super_admin_uid text not null,
  super_admin_email text not null,
  target_user_id text not null,
  target_user_email text,
  target_user_name text not null default '',
  target_user_role text not null,
  target_user_type text not null check (target_user_type in ('staff', 'student')),
  school_id text not null default 'success-sarthi',
  reason text not null,
  status text not null default 'active' check (status in ('active', 'ended', 'revoked', 'expired')),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  duration_seconds integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_impersonation_sessions_active
  on public.impersonation_sessions (status, expires_at);

create index if not exists idx_impersonation_sessions_admin
  on public.impersonation_sessions (super_admin_uid, started_at desc);

create index if not exists idx_impersonation_sessions_school
  on public.impersonation_sessions (school_id, started_at desc);

drop trigger if exists trg_impersonation_sessions_updated on public.impersonation_sessions;
create trigger trg_impersonation_sessions_updated
  before update on public.impersonation_sessions
  for each row execute function public.set_updated_at();

-- Enable RLS with NO client read/write policies (service_role only)
alter table public.impersonation_sessions enable row level security;

-- 5. Server-only Impersonation Audit Logs (immutable trail)
create table if not exists public.impersonation_audit_logs (
  id text primary key default ('ial_' || encode(gen_random_bytes(8), 'hex')),
  session_id text not null,
  super_admin_uid text not null,
  super_admin_email text not null,
  target_user_id text not null,
  target_user_role text not null,
  school_id text not null default 'success-sarthi',
  action text not null,
  details jsonb not null default '{}'::jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists idx_impersonation_audit_session
  on public.impersonation_audit_logs (session_id, created_at desc);

create index if not exists idx_impersonation_audit_school
  on public.impersonation_audit_logs (school_id, created_at desc);

-- Enable RLS with NO client read/write policies (service_role only)
alter table public.impersonation_audit_logs enable row level security;
