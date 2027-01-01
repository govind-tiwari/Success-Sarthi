-- Generated from supabase/migrations/0008_security_hardening.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- 0008_security_hardening.sql
-- Hardens SECURITY DEFINER RPCs, RLS policies, column-level UPDATE privileges,
-- financial CHECK constraints, and missing lookup indexes.

-- 1. Lock down SECURITY DEFINER RPCs to service_role and pin search_path
do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'next_student_id'
  ) then
    execute 'alter function public.next_student_id(text) set search_path = public, pg_temp';
    execute 'revoke execute on function public.next_student_id(text) from public, anon, authenticated';
    execute 'grant execute on function public.next_student_id(text) to service_role';
  end if;

  -- Revoke all overloads of upsert_user_profile from public/anon/authenticated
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
  end;
end $$;

-- 2. Only expose visible CMS content items publicly on erp_records
drop policy if exists public_read_erp_content on public.erp_records;
create policy public_read_erp_content on public.erp_records
  for select
  using (
    collection = 'content'
    and coalesce((data->>'visible')::boolean, false) = true
  );

-- 3. Restrict staff recipient updates on in_app_notifications to read-state columns only
revoke update on public.in_app_notifications from authenticated;
grant update (is_read, read_at) on public.in_app_notifications to authenticated;

-- 4. Financial non-negative CHECK constraints (NOT VALID avoids failing on legacy bad rows)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'chk_school_classes_monthly_fee_nonneg') then
    alter table public.school_classes
      add constraint chk_school_classes_monthly_fee_nonneg check (monthly_fee >= 0) not valid;
  end if;

  if not exists (select 1 from pg_constraint where conname = 'chk_fee_bills_amounts_nonneg') then
    alter table public.fee_bills
      add constraint chk_fee_bills_amounts_nonneg
      check (subtotal >= 0 and discount >= 0 and late_fee >= 0 and total >= 0) not valid;
  end if;
end $$;

-- 5. Indexes for student loginId lookup and account audit queries
create index if not exists idx_erp_records_student_login_id
  on public.erp_records (school_id, upper(btrim(coalesce(data->>'loginId', ''))))
  where collection = 'students';

create index if not exists idx_account_audit_school_target
  on public.account_audit_logs (school_id, target_uid);
