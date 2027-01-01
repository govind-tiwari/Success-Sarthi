-- Generated from supabase/migrations/0017_fee_monthly_ledger_history.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0017
-- Month-wise fee / due calculation (Part C)
--   1. Effective-dated fee history (append-only):
--      - class_fee_history
--      - student_special_fee_history (special fee overrides class fee)
--      - student_month_fee_overrides (admin change for intended month(s))
--   2. public.resolve_fee_paise(...) mirroring the authoritative TS ledger
--      priority: month override > special > class > invoice base >
--      enrollment current fee (current/future month only). Historical
--      months with no history/invoice resolve to NULL (unknown), never to
--      today's fee.
--   3. generate_monthly_invoices repriced per period from history, due on
--      the joining date for the joining month and on the 1st afterwards.
--   4. Read-only fee_reconciliation_issues view flagging ambiguous legacy
--      data. No historical payment transaction is rewritten or backfilled
--      by this migration; backfill is a separate admin-reviewed step.
-- SAFE TO RERUN — additive only, no DROP TABLE / TRUNCATE / data rewrite.
-- Rollback: drop the view, resolve_fee_paise and the three history tables,
-- and restore the 0012 generate_monthly_invoices body. Payment, invoice
-- and ledger data are not modified by this migration itself.
-- This migration has NOT been run against production.
-- =============================================================================

create extension if not exists "pgcrypto" with schema extensions cascade;

-- ---------------------------------------------------------------------------
-- 1. Class fee history (effective-dated, append-only)
-- ---------------------------------------------------------------------------
create table if not exists public.class_fee_history (
  id text primary key default ('cfh_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  class_name text not null,
  section text not null default '',
  monthly_fee_paise bigint not null check (monthly_fee_paise >= 0),
  effective_from_period text not null check (effective_from_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  effective_to_period text check (effective_to_period is null or effective_to_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  created_by text not null,
  created_by_name text,
  reason text,
  source text not null default 'admin_class_fee',
  created_at timestamptz not null default now(),
  check (effective_to_period is null or effective_to_period >= effective_from_period)
);

create index if not exists idx_class_fee_history_lookup
  on public.class_fee_history (school_id, class_name, section, effective_from_period);

alter table public.class_fee_history enable row level security;
drop policy if exists service_role_all_class_fee_history on public.class_fee_history;
create policy service_role_all_class_fee_history on public.class_fee_history
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 2. Student special fee history (overrides class fee)
-- ---------------------------------------------------------------------------
create table if not exists public.student_special_fee_history (
  id text primary key default ('sfh_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  student_id text not null,
  monthly_fee_paise bigint not null check (monthly_fee_paise >= 0),
  effective_from_period text not null check (effective_from_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  effective_to_period text check (effective_to_period is null or effective_to_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  created_by text not null,
  created_by_name text,
  reason text,
  source text not null default 'admin_special_fee',
  created_at timestamptz not null default now(),
  check (effective_to_period is null or effective_to_period >= effective_from_period)
);

create index if not exists idx_special_fee_history_lookup
  on public.student_special_fee_history (school_id, student_id, effective_from_period);

alter table public.student_special_fee_history enable row level security;
drop policy if exists service_role_all_special_fee_history on public.student_special_fee_history;
create policy service_role_all_special_fee_history on public.student_special_fee_history
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 3. Student month fee overrides (exactly the intended month)
-- Append-only: a correction inserts a newer row; latest created_at wins.
-- ---------------------------------------------------------------------------
create table if not exists public.student_month_fee_overrides (
  id text primary key default ('mfo_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  student_id text not null,
  billing_period text not null check (billing_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  monthly_fee_paise bigint not null check (monthly_fee_paise >= 0),
  created_by text not null,
  created_by_name text,
  reason text not null,
  source text not null default 'admin_month_override',
  created_at timestamptz not null default now()
);

create index if not exists idx_month_fee_overrides_lookup
  on public.student_month_fee_overrides (school_id, student_id, billing_period, created_at desc);

alter table public.student_month_fee_overrides enable row level security;
drop policy if exists service_role_all_month_fee_overrides on public.student_month_fee_overrides;
create policy service_role_all_month_fee_overrides on public.student_month_fee_overrides
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- History is append-only, like fee_ledger_entries and billing_audit_logs.
create or replace function public.prevent_fee_history_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'fee history is append-only; insert a correcting row instead';
end;
$$;

drop trigger if exists trg_prevent_class_fee_history_mutation on public.class_fee_history;
create trigger trg_prevent_class_fee_history_mutation
  before update or delete on public.class_fee_history
  for each row execute function public.prevent_fee_history_mutation();

drop trigger if exists trg_prevent_special_fee_history_mutation on public.student_special_fee_history;
create trigger trg_prevent_special_fee_history_mutation
  before update or delete on public.student_special_fee_history
  for each row execute function public.prevent_fee_history_mutation();

drop trigger if exists trg_prevent_month_fee_override_mutation on public.student_month_fee_overrides;
create trigger trg_prevent_month_fee_override_mutation
  before update or delete on public.student_month_fee_overrides
  for each row execute function public.prevent_fee_history_mutation();

-- ---------------------------------------------------------------------------
-- 4. Fee applicable to exactly one period (mirrors resolveApplicableFeePaise)
-- Returns NULL when the historical fee is unknown.
-- ---------------------------------------------------------------------------
create or replace function public.resolve_fee_paise(
  p_school_id text,
  p_student_id text,
  p_class_name text,
  p_section text,
  p_period text,
  p_current_period text,
  p_invoice_base_paise bigint default null,
  p_current_fee_paise bigint default null
)
returns bigint
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_fee bigint;
begin
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid billing period "%". Expected YYYY-MM.', p_period;
  end if;

  select monthly_fee_paise into v_fee
  from public.student_month_fee_overrides
  where school_id = p_school_id and student_id = p_student_id
    and billing_period = p_period
  order by created_at desc, id desc
  limit 1;
  if found then return v_fee; end if;

  select monthly_fee_paise into v_fee
  from public.student_special_fee_history
  where school_id = p_school_id and student_id = p_student_id
    and effective_from_period <= p_period
    and (effective_to_period is null or effective_to_period >= p_period)
  order by effective_from_period desc, created_at desc, id desc
  limit 1;
  if found then return v_fee; end if;

  select monthly_fee_paise into v_fee
  from public.class_fee_history
  where school_id = p_school_id
    and lower(btrim(class_name)) = lower(btrim(coalesce(p_class_name, '')))
    and (btrim(section) = '' or lower(btrim(section)) = lower(btrim(coalesce(p_section, ''))))
    and effective_from_period <= p_period
    and (effective_to_period is null or effective_to_period >= p_period)
  order by effective_from_period desc, created_at desc, id desc
  limit 1;
  if found then return v_fee; end if;

  if p_invoice_base_paise is not null then
    return p_invoice_base_paise;
  end if;

  if p_period >= p_current_period and p_current_fee_paise is not null then
    return p_current_fee_paise;
  end if;

  return null;
end;
$$;

revoke execute on function public.resolve_fee_paise(text, text, text, text, text, text, bigint, bigint) from public, anon, authenticated;
grant execute on function public.resolve_fee_paise(text, text, text, text, text, text, bigint, bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Monthly invoice generation priced from history, due 1st / joining date.
-- Displayed dues do not depend on invoice existence (TS ledger), so a
-- historical month with unknown fee is skipped and counted, not priced
-- at today's enrollment fee.
-- ---------------------------------------------------------------------------
create or replace function public.generate_monthly_invoices(
  p_school_id text,
  p_period text,
  p_dry_run boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_period text;
  v_current_period text;
  v_enrollment record;
  v_fee bigint;
  v_due_date date;
  v_created_count integer := 0;
  v_skipped_count integer := 0;
  v_unknown_count integer := 0;
  v_total_paise bigint := 0;
  v_invoice_id text;
  v_exists boolean;
begin
  v_period := btrim(coalesce(p_period, ''));
  if v_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid billing period "%". Expected YYYY-MM.', p_period;
  end if;
  v_current_period := to_char((now() at time zone 'Asia/Kolkata'), 'YYYY-MM');

  for v_enrollment in
    select * from public.student_fee_enrollments
    where school_id = p_school_id
      and is_active = true
      and status = 'active'
      and start_period <= v_period
      and (end_period is null or end_period >= v_period)
    order by student_id
  loop
    select exists (
      select 1 from public.fee_invoices
      where school_id = p_school_id
        and student_id = v_enrollment.student_id
        and billing_period = v_period
    ) into v_exists;

    if v_exists then
      v_skipped_count := v_skipped_count + 1;
      continue;
    end if;

    v_fee := public.resolve_fee_paise(
      p_school_id,
      v_enrollment.student_id,
      v_enrollment.class_name,
      v_enrollment.section,
      v_period,
      v_current_period,
      null,
      v_enrollment.monthly_fee_paise
    );

    if v_fee is null then
      v_unknown_count := v_unknown_count + 1;
      continue;
    end if;
    if v_fee <= 0 then
      v_skipped_count := v_skipped_count + 1;
      continue;
    end if;

    if v_period = v_enrollment.start_period
       and to_char(v_enrollment.enrollment_date, 'YYYY-MM') = v_period then
      v_due_date := v_enrollment.enrollment_date;
    else
      v_due_date := to_date(v_period || '-01', 'YYYY-MM-DD');
    end if;

    v_created_count := v_created_count + 1;
    v_total_paise := v_total_paise + v_fee;

    if not coalesce(p_dry_run, false) then
      insert into public.fee_invoices (
        school_id, student_id, student_name, class_name, billing_period,
        due_date, base_amount_paise, discount_paise, late_fee_paise,
        amount_due_paise, amount_paid_paise, status
      ) values (
        p_school_id, v_enrollment.student_id,
        coalesce(v_enrollment.student_name, ''),
        coalesce(v_enrollment.class_name, ''),
        v_period, v_due_date, v_fee, 0, 0, v_fee, 0, 'unpaid'
      )
      on conflict (school_id, student_id, billing_period) do nothing
      returning id into v_invoice_id;

      if v_invoice_id is not null then
        insert into public.fee_ledger_entries (
          school_id, student_id, invoice_id, entry_type, amount_paise,
          direction, description, created_by
        ) values (
          p_school_id, v_enrollment.student_id, v_invoice_id,
          'invoice_charge', v_fee, 'debit',
          'Monthly tuition fee invoice for ' || v_period,
          'system:monthly-billing'
        );
      end if;
    end if;
  end loop;

  if not coalesce(p_dry_run, false) and v_created_count > 0 then
    insert into public.billing_audit_logs (
      school_id, actor_id, actor_name, actor_role,
      action, entity_type, entity_id, reason, metadata
    ) values (
      p_school_id, 'system:monthly-billing', 'Monthly Billing Cron', 'system',
      'invoices.monthly_generated', 'fee_invoice_batch', v_period,
      'Automated monthly invoice generation',
      jsonb_build_object(
        'period', v_period,
        'createdCount', v_created_count,
        'skippedCount', v_skipped_count,
        'unknownFeeCount', v_unknown_count,
        'totalPaise', v_total_paise
      )
    );
  end if;

  return jsonb_build_object(
    'schoolId', p_school_id,
    'period', v_period,
    'dryRun', coalesce(p_dry_run, false),
    'createdCount', v_created_count,
    'skippedCount', v_skipped_count,
    'unknownFeeCount', v_unknown_count,
    'totalPaise', v_total_paise
  );
end;
$$;

revoke execute on function public.generate_monthly_invoices(text, text, boolean) from public, anon, authenticated;
grant execute on function public.generate_monthly_invoices(text, text, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Read-only reconciliation report. Flags ambiguous legacy data for an
-- admin decision; nothing here allocates a payment to a month or invents
-- a historical fee.
-- ---------------------------------------------------------------------------
create or replace view public.fee_reconciliation_issues as
  select s.school_id, s.student_id, null::text as period,
         'verified_payment_without_month'::text as code,
         'Verified submission ' || s.id || ' has no selected month' as detail,
         coalesce(s.verified_amount_paise, s.submitted_amount_paise)::bigint as amount_paise
  from public.fee_payment_submissions s
  where s.status = 'verified'
    and coalesce(array_length(s.selected_periods, 1), 0) = 0
  union all
  select s.school_id, s.student_id, null::text,
         'verified_payment_without_allocation',
         'Verified submission ' || s.id || ' has no allocation rows',
         coalesce(s.verified_amount_paise, s.submitted_amount_paise)::bigint
  from public.fee_payment_submissions s
  where s.status = 'verified'
    and coalesce(array_length(s.selected_periods, 1), 0) > 0
    and not exists (
      select 1 from public.fee_payment_allocations a where a.submission_id = s.id
    )
  union all
  select i.school_id, i.student_id, i.billing_period,
         'allocation_invoice_paid_mismatch',
         'Invoice ' || i.id || ' paid cache differs from verified allocations',
         (i.amount_paid_paise - coalesce(a.allocated_paise, 0))::bigint
  from public.fee_invoices i
  left join (
    select invoice_id, sum(allocated_paise) as allocated_paise
    from public.fee_payment_allocations group by invoice_id
  ) a on a.invoice_id = i.id
  where i.status <> 'void'
    and i.amount_paid_paise <> coalesce(a.allocated_paise, 0)
  union all
  select i.school_id, i.student_id, i.billing_period,
         'non_month_or_discounted_invoice',
         'Invoice ' || i.id || ' is an opening/adjustment or discounted invoice; original month fee needs review',
         i.amount_due_paise::bigint
  from public.fee_invoices i
  where i.status <> 'void'
    and (i.discount_paise > 0 or i.notes like '%[ADJUSTMENT]%' or i.notes like '%[OPENING_BALANCE]%')
  union all
  select s.school_id, min(s.student_id), null::text,
         'duplicate_verified_utr',
         'UTR ' || upper(btrim(s.reference_utr)) || ' appears on multiple verified submissions',
         sum(coalesce(s.verified_amount_paise, s.submitted_amount_paise))::bigint
  from public.fee_payment_submissions s
  where s.status = 'verified' and btrim(coalesce(s.reference_utr, '')) <> ''
  group by s.school_id, upper(btrim(s.reference_utr))
  having count(*) > 1
  union all
  select e.school_id, e.student_id, to_char(m.month_start, 'YYYY-MM'),
         'missing_invoice_month',
         'No invoice for a month in joining..current; due is calculated month-wise and the historical fee must be confirmed if unknown',
         null::bigint
  from public.student_fee_enrollments e
  cross join lateral generate_series(
    to_date(e.start_period || '-01', 'YYYY-MM-DD'),
    least(
      to_date(to_char((now() at time zone 'Asia/Kolkata'), 'YYYY-MM') || '-01', 'YYYY-MM-DD'),
      coalesce(to_date(e.end_period || '-01', 'YYYY-MM-DD'),
               to_date(to_char((now() at time zone 'Asia/Kolkata'), 'YYYY-MM') || '-01', 'YYYY-MM-DD'))
    ),
    interval '1 month'
  ) as m(month_start)
  where not exists (
    select 1 from public.fee_invoices i
    where i.school_id = e.school_id and i.student_id = e.student_id
      and i.billing_period = to_char(m.month_start, 'YYYY-MM')
  );

revoke all on public.fee_reconciliation_issues from public, anon, authenticated;
grant select on public.fee_reconciliation_issues to service_role;
