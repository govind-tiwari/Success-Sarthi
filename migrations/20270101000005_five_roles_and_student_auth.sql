-- Generated from supabase/migrations/0005_five_roles_and_student_auth.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0005
-- 1. Expands user_profiles to support the 5 canonical roles:
--    'owner' (admin), 'executive', 'staff', 'teacher', 'parent' (student/parent)
--    (keeps legacy values for non-destructive compatibility)
-- 2. New non-owner sign-ins default to approval_status = 'pending_review'
--    so they stay on the public school home page until Owner assigns a role.
-- 3. Creates server-only student_credentials table for Student ID + password
--    login with mandatory first-login password reset.
-- SAFE TO RERUN — contains NO DROP TABLE, TRUNCATE, or destructive DELETE.
-- =============================================================================

-- 1. Expand user_profiles role check to include all 5 roles
alter table public.user_profiles
  drop constraint if exists user_profiles_role_check;

alter table public.user_profiles
  add constraint user_profiles_role_check check (
    role in (
      'owner', 'executive', 'staff', 'teacher', 'parent',
      'admin', 'office_staff', 'student_parent', 'visitor'
    )
  );

-- Default new users to unprivileged pending state until Owner assigns one of the 5 roles
alter table public.user_profiles
  alter column role set default 'parent';

alter table public.user_profiles
  alter column approval_status set default 'pending_review';

-- 2. Server-only Student Login Credentials (salted scrypt hash; never exposed via anon RLS)
create table if not exists public.student_credentials (
  school_id text not null default 'success-sarthi',
  student_id text not null,
  login_id text not null,
  password_hash text not null,
  must_change_password boolean not null default true,
  password_changed_at timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (school_id, student_id),
  unique (school_id, login_id)
);

create index if not exists idx_student_creds_login
  on public.student_credentials (school_id, upper(login_id));

drop trigger if exists trg_student_credentials_updated on public.student_credentials;
create trigger trg_student_credentials_updated
  before update on public.student_credentials
  for each row execute function public.set_updated_at();

-- Enable RLS with NO public/client policies (accessible strictly via server service_role APIs)
alter table public.student_credentials enable row level security;

-- 3. Update upsert_user_profile RPC:
--    - Verified primary owner email -> role='owner', approval_status='approved', is_protected_admin=true
--    - Every other new user -> approval_status='pending_review' until Owner assigns one of the 5 roles
--    - Never overwrites an already-assigned role or approval status on subsequent logins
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
  v_is_primary_owner boolean;
  v_initial_role text;
  v_initial_approval text;
begin
  v_is_primary_owner := (
    lower(coalesce(p_email, '')) = 'govindtiwari1998@gmail.com'
    and coalesce(p_email_verified, false)
  );

  if v_is_primary_owner then
    v_initial_role := 'owner';
    v_initial_approval := 'approved';
  else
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
    v_initial_role, coalesce(p_auth_provider, 'firebase'), v_initial_approval, v_is_primary_owner,
    case when p_is_sign_in then 1 else 0 end,
    now(), now(),
    jsonb_build_array(coalesce(p_auth_provider, 'firebase'))
  )
  on conflict (school_id, user_id) do update set
    email = excluded.email,
    display_name = case when excluded.display_name <> '' then excluded.display_name else public.user_profiles.display_name end,
    email_verified = public.user_profiles.email_verified or excluded.email_verified,
    role = case
      when public.user_profiles.is_protected_admin or excluded.is_protected_admin then 'owner'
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
