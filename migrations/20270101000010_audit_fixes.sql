-- Generated from supabase/migrations/0010_audit_fixes.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0010 (Security & Audit Fixes)
-- 1. Adds 'nfc_revocations' to erp_records_collection_check.
-- 2. Adds coaching ID sequence columns to school_settings.
-- 3. Fixes race condition in next_student_id(text) using INSERT ... ON CONFLICT
--    and adds atomic next_coaching_id(text) RPC (search_path + service_role only).
-- 4. Replaces unsafe (data->>'visible')::boolean cast in public_read_erp_content.
-- 5. Hardens column-level UPDATE grant on in_app_notifications (revokes PUBLIC).
-- 6. Hardens RLS on audit_logs, user_activity_logs, admission_enquiries, erp_records.
-- 7. Adds token_version column to student_credentials for instant revocation.
-- 8. Adds safe unique case-insensitive indexes for login IDs and NFC cardUid.
-- 9. Adds missing B-tree performance indexes.
-- 10. Pins search_path on current_app_role() and set_updated_at().
-- 11. Allows 'email_password' in user_profiles.auth_provider CHECK constraint.
-- SAFE TO RERUN — additive, idempotent, no destructive DROP TABLE / TRUNCATE.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Expand erp_records_collection_check to include 'nfc_revocations'
-- ---------------------------------------------------------------------------
alter table public.erp_records
  drop constraint if exists erp_records_collection_check;

alter table public.erp_records
  add constraint erp_records_collection_check check (collection in (
    'settings', 'content', 'classes', 'students', 'staff',
    'admissions', 'readers', 'attendance', 'inventory',
    'bills', 'notices', 'academics', 'holidays', 'audit_logs',
    'users', 'activity_logs', 'nfc_revocations'
  ));

-- ---------------------------------------------------------------------------
-- 2. Add coaching ID sequence columns on school_settings
-- ---------------------------------------------------------------------------
alter table public.school_settings
  add column if not exists coaching_id_prefix text not null default 'SC-2026-',
  add column if not exists coaching_id_next_seq integer not null default 1,
  add column if not exists coaching_id_padding integer not null default 3,
  add column if not exists coaching_id_suffix text not null default '';

-- ---------------------------------------------------------------------------
-- 3. Pin search_path on helper functions
-- ---------------------------------------------------------------------------
alter function public.current_app_role() set search_path = public, pg_temp;
alter function public.set_updated_at() set search_path = public, pg_temp;

-- ---------------------------------------------------------------------------
-- 4. Atomic, race-free next_student_id(text) and next_coaching_id(text) RPCs
-- ---------------------------------------------------------------------------
create or replace function public.next_student_id(p_school_id text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prefix text;
  v_seq integer;
  v_pad integer;
  v_suffix text;
  v_formatted text;
begin
  insert into public.school_settings (
    school_id,
    school_name,
    student_id_prefix,
    student_id_next_seq,
    student_id_padding,
    student_id_suffix
  )
  values (
    p_school_id,
    'Success Sarthi',
    'SS-2026-',
    2,
    3,
    ''
  )
  on conflict (school_id) do update set
    student_id_next_seq = public.school_settings.student_id_next_seq + 1
  returning
    student_id_prefix,
    student_id_next_seq - 1,
    student_id_padding,
    student_id_suffix
  into v_prefix, v_seq, v_pad, v_suffix;

  v_formatted := case
    when coalesce(v_pad, 0) > 0 then lpad(v_seq::text, v_pad, '0')
    else v_seq::text
  end;
  return coalesce(v_prefix, '') || v_formatted || coalesce(v_suffix, '');
end;
$$;

revoke execute on function public.next_student_id(text) from public, anon, authenticated;
grant execute on function public.next_student_id(text) to service_role;

create or replace function public.next_coaching_id(p_school_id text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prefix text;
  v_seq integer;
  v_pad integer;
  v_suffix text;
  v_formatted text;
begin
  insert into public.school_settings (
    school_id,
    school_name,
    coaching_id_prefix,
    coaching_id_next_seq,
    coaching_id_padding,
    coaching_id_suffix
  )
  values (
    p_school_id,
    'Success Sarthi',
    'SC-2026-',
    2,
    3,
    ''
  )
  on conflict (school_id) do update set
    coaching_id_next_seq = public.school_settings.coaching_id_next_seq + 1
  returning
    coaching_id_prefix,
    coaching_id_next_seq - 1,
    coaching_id_padding,
    coaching_id_suffix
  into v_prefix, v_seq, v_pad, v_suffix;

  v_formatted := case
    when coalesce(v_pad, 0) > 0 then lpad(v_seq::text, v_pad, '0')
    else v_seq::text
  end;
  return coalesce(v_prefix, '') || v_formatted || coalesce(v_suffix, '');
end;
$$;

revoke execute on function public.next_coaching_id(text) from public, anon, authenticated;
grant execute on function public.next_coaching_id(text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Fix in_app_notifications column-level UPDATE grant (revoke from PUBLIC)
-- ---------------------------------------------------------------------------
revoke update on public.in_app_notifications from public, anon, authenticated;
grant update (is_read, read_at) on public.in_app_notifications to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Harden RLS policies on audit_logs, user_activity_logs,
--    admission_enquiries, and erp_records
-- ---------------------------------------------------------------------------

-- 6a. audit_logs: drop permissive auth_insert_audit; restrict to matching actor_uid & tenant
drop policy if exists "auth_insert_audit" on public.audit_logs;
create policy "auth_insert_audit_scoped" on public.audit_logs
  for insert
  with check (
    public.current_jwt_role() = 'service_role'
    or (
      public.current_jwt_role() = 'authenticated'
      and actor_uid = (select auth.uid())
      and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
    )
  );

-- 6b. user_activity_logs: drop permissive auth_insert_activity_logs; require actor_uid = (select auth.uid())
drop policy if exists "auth_insert_activity_logs" on public.user_activity_logs;
create policy "auth_insert_activity_logs_scoped" on public.user_activity_logs
  for insert
  with check (
    public.current_jwt_role() = 'service_role'
    or (
      public.current_jwt_role() = 'authenticated'
      and actor_uid = (select auth.uid())
      and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
    )
  );

-- 6c. admission_enquiries: restrict public inserts to status = 'pending'
drop policy if exists "public_insert_admission" on public.admission_enquiries;
create policy "public_insert_admission" on public.admission_enquiries
  for insert
  with check (coalesce(status, 'pending') = 'pending');

-- 6d. erp_records: safe JSONB boolean check + collection/role/tenant-scoped policies
drop policy if exists "public_read_erp_content" on public.erp_records;
create policy "public_read_erp_content" on public.erp_records
  for select
  using (
    collection = 'content'
    and (data->'visible') = 'true'::jsonb
  );

drop policy if exists "public_insert_admission_record" on public.erp_records;
create policy "public_insert_admission_record" on public.erp_records
  for insert
  with check (
    collection = 'admissions'
    and coalesce(data->>'status', 'pending') = 'pending'
  );

drop policy if exists "staff_write_erp_records" on public.erp_records;
drop policy if exists "tenant_staff_read_erp_records" on public.erp_records;
drop policy if exists "admin_write_erp_records" on public.erp_records;
drop policy if exists "staff_write_operational_erp_records" on public.erp_records;
drop policy if exists "teacher_write_classroom_erp_records" on public.erp_records;

create policy "tenant_staff_read_erp_records" on public.erp_records
  for select
  using (
    public.current_app_role() = 'super_admin'
    or (
      public.current_app_role() in ('owner', 'admin', 'executive', 'staff', 'office_staff', 'teacher')
      and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
    )
  );

create policy "admin_write_erp_records" on public.erp_records
  for all
  using (
    collection in (
      'settings', 'content', 'classes', 'students', 'staff',
      'admissions', 'readers', 'attendance', 'inventory',
      'bills', 'notices', 'academics', 'holidays', 'nfc_revocations'
    )
    and (
      public.current_app_role() = 'super_admin'
      or (
        public.current_app_role() in ('owner', 'admin', 'executive')
        and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
      )
    )
  )
  with check (
    collection in (
      'settings', 'content', 'classes', 'students', 'staff',
      'admissions', 'readers', 'attendance', 'inventory',
      'bills', 'notices', 'academics', 'holidays', 'nfc_revocations'
    )
    and (
      public.current_app_role() = 'super_admin'
      or (
        public.current_app_role() in ('owner', 'admin', 'executive')
        and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
      )
    )
  );

create policy "staff_write_operational_erp_records" on public.erp_records
  for all
  using (
    public.current_app_role() in ('staff', 'office_staff')
    and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
    and collection in (
      'content', 'classes', 'students', 'admissions', 'readers',
      'attendance', 'inventory', 'bills', 'notices', 'academics',
      'holidays', 'nfc_revocations'
    )
  )
  with check (
    public.current_app_role() in ('staff', 'office_staff')
    and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
    and collection in (
      'content', 'classes', 'students', 'admissions', 'readers',
      'attendance', 'inventory', 'bills', 'notices', 'academics',
      'holidays', 'nfc_revocations'
    )
  );

create policy "teacher_write_classroom_erp_records" on public.erp_records
  for all
  using (
    public.current_app_role() = 'teacher'
    and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
    and collection in ('attendance', 'academics', 'notices')
  )
  with check (
    public.current_app_role() = 'teacher'
    and school_id = (public.current_jwt() -> 'app_metadata' ->> 'school_id')
    and collection in ('attendance', 'academics', 'notices')
  );

-- ---------------------------------------------------------------------------
-- 7. Add token_version column to student_credentials for session revocation
-- ---------------------------------------------------------------------------
alter table public.student_credentials
  add column if not exists token_version integer not null default 1;

-- ---------------------------------------------------------------------------
-- 8. Safe case-insensitive unique indexes (skip cleanly with NOTICE if dupes exist)
-- ---------------------------------------------------------------------------
do $$
begin
  create unique index if not exists uq_student_credentials_school_login_upper
    on public.student_credentials (school_id, upper(login_id));
exception
  when unique_violation then
    raise notice 'Skipped uq_student_credentials_school_login_upper: duplicate case-insensitive login_id rows exist.';
end $$;

do $$
begin
  create unique index if not exists uq_erp_students_login_id_upper
    on public.erp_records (school_id, (upper(btrim(coalesce(data->>'loginId', '')))))
    where collection = 'students' and btrim(coalesce(data->>'loginId', '')) <> '';
exception
  when unique_violation then
    raise notice 'Skipped uq_erp_students_login_id_upper: duplicate case-insensitive student loginId rows exist.';
end $$;

do $$
begin
  create unique index if not exists uq_erp_students_card_uid
    on public.erp_records (school_id, (upper(regexp_replace(coalesce(data->>'cardUid', ''), '[:\-\s]', '', 'g'))))
    where collection = 'students' and regexp_replace(coalesce(data->>'cardUid', ''), '[:\-\s]', '', 'g') <> '';
exception
  when unique_violation then
    raise notice 'Skipped uq_erp_students_card_uid: duplicate student cardUid rows exist.';
end $$;

do $$
begin
  create unique index if not exists uq_erp_staff_card_uid
    on public.erp_records (school_id, (upper(regexp_replace(coalesce(data->>'cardUid', ''), '[:\-\s]', '', 'g'))))
    where collection = 'staff' and regexp_replace(coalesce(data->>'cardUid', ''), '[:\-\s]', '', 'g') <> '';
exception
  when unique_violation then
    raise notice 'Skipped uq_erp_staff_card_uid: duplicate staff cardUid rows exist.';
end $$;

-- ---------------------------------------------------------------------------
-- 9. Missing B-tree performance indexes
-- ---------------------------------------------------------------------------
create index if not exists idx_user_profiles_school_last_login
  on public.user_profiles (school_id, last_login_at desc);

create index if not exists idx_user_profiles_last_login
  on public.user_profiles (last_login_at desc);

create index if not exists idx_account_audit_created
  on public.account_audit_logs (created_at desc);

create index if not exists idx_notification_outbox_created
  on public.notification_outbox (created_at desc);

create index if not exists idx_impersonation_sessions_started
  on public.impersonation_sessions (started_at desc);

create index if not exists idx_impersonation_audit_created
  on public.impersonation_audit_logs (created_at desc);

create index if not exists idx_erp_records_collection
  on public.erp_records (collection);

-- ---------------------------------------------------------------------------
-- 10. Allow 'email_password' in user_profiles.auth_provider CHECK constraint
-- ---------------------------------------------------------------------------
alter table public.user_profiles
  drop constraint if exists user_profiles_auth_provider_check;

alter table public.user_profiles
  add constraint user_profiles_auth_provider_check check (
    auth_provider in ('firebase', 'supabase', 'cognito', 'email_password', 'local')
  );
