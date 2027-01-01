-- Generated from supabase/migrations/0012_fee_management_system.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0012
-- Fee Management & Billing System (Integer Paise — zero float math)
--   1. Safely allow 'payment_events' in erp_records_collection_check
--   2. Tables:
--      - billing_settings
--      - student_fee_enrollments
--      - fee_offers
--      - fee_invoices
--      - fee_payment_submissions
--      - fee_payment_allocations
--      - fee_ledger_entries (append-only, immutable trigger)
--      - fee_offer_redemptions
--      - fee_receipts
--      - billing_audit_logs (append-only, immutable trigger)
--   3. Strict RLS (service_role full access; block direct anon/authenticated writes)
--   4. Atomic SECURITY DEFINER RPCs (service_role only, pinned search_path):
--      - next_receipt_number(p_school_id text)
--      - generate_monthly_invoices(p_school_id text, p_period text, p_dry_run boolean)
--      - verify_payment_submission(...)
--      - reject_payment_submission(...)
-- SAFE TO RERUN — additive, idempotent, no destructive DROP TABLE / TRUNCATE.
-- =============================================================================

create extension if not exists "pgcrypto" with schema extensions cascade;

-- ---------------------------------------------------------------------------
-- 1. Safely expand erp_records_collection_check to include 'payment_events'
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.erp_records') is not null then
    alter table public.erp_records
      drop constraint if exists erp_records_collection_check;

    alter table public.erp_records
      add constraint erp_records_collection_check check (collection in (
        'settings', 'content', 'classes', 'students', 'staff',
        'admissions', 'readers', 'attendance', 'inventory',
        'bills', 'notices', 'academics', 'holidays', 'audit_logs',
        'users', 'activity_logs', 'nfc_revocations', 'payment_events'
      ));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Billing Settings (per school)
-- ---------------------------------------------------------------------------
create table if not exists public.billing_settings (
  school_id text primary key,
  currency text not null default 'INR',
  receipt_prefix text not null default 'RCP-',
  receipt_next_seq bigint not null default 1 check (receipt_next_seq >= 1),
  receipt_padding integer not null default 6 check (receipt_padding >= 1 and receipt_padding <= 12),
  due_day_of_month integer not null default 10 check (due_day_of_month >= 1 and due_day_of_month <= 28),
  late_fee_paise bigint not null default 0 check (late_fee_paise >= 0),
  auto_generate_monthly boolean not null default true,
  upi_id text default '',
  upi_payee_name text default '',
  bank_account_name text default '',
  bank_account_number text default '',
  bank_ifsc text default '',
  bank_name text default '',
  qr_code_url text default '',
  payment_instructions text default '',
  public_offer_banner_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_billing_settings_updated on public.billing_settings;
create trigger trg_billing_settings_updated
  before update on public.billing_settings
  for each row execute function public.set_updated_at();

alter table public.billing_settings enable row level security;

drop policy if exists service_role_all_billing_settings on public.billing_settings;
create policy service_role_all_billing_settings on public.billing_settings
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 3. Student Fee Enrollments (unique per school_id, student_id)
-- ---------------------------------------------------------------------------
create table if not exists public.student_fee_enrollments (
  id text primary key default ('sfe_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  student_id text not null,
  student_name text default '',
  class_name text default '',
  section text default '',
  monthly_fee_paise bigint not null default 0 check (monthly_fee_paise >= 0),
  enrollment_date date not null default current_date,
  start_period text not null check (start_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  end_period text check (end_period is null or end_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status text not null default 'active' check (status in ('active', 'paused', 'withdrawn')),
  is_active boolean not null default true,
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, student_id)
);

create index if not exists idx_sfe_school_active
  on public.student_fee_enrollments (school_id, is_active, status);

create index if not exists idx_sfe_school_class
  on public.student_fee_enrollments (school_id, class_name);

drop trigger if exists trg_sfe_updated on public.student_fee_enrollments;
create trigger trg_sfe_updated
  before update on public.student_fee_enrollments
  for each row execute function public.set_updated_at();

alter table public.student_fee_enrollments enable row level security;

drop policy if exists service_role_all_sfe on public.student_fee_enrollments;
create policy service_role_all_sfe on public.student_fee_enrollments
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 4. Fee Offers (fixed | percentage | bundle | advance)
-- ---------------------------------------------------------------------------
create table if not exists public.fee_offers (
  id text primary key default ('ofr_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  code text not null,
  title text not null,
  description text default '',
  offer_type text not null check (offer_type in ('fixed', 'percentage', 'bundle', 'advance')),
  scope text not null default 'global' check (scope in ('global', 'class', 'student')),
  is_public boolean not null default false,
  target_class_names text[] not null default '{}',
  target_student_ids text[] not null default '{}',
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  discount_bps integer not null default 0 check (discount_bps >= 0 and discount_bps <= 10000),
  bundle_months integer not null default 0 check (bundle_months >= 0),
  bundle_total_paise bigint not null default 0 check (bundle_total_paise >= 0),
  applicable_periods text[] not null default '{}',
  min_months integer not null default 1 check (min_months >= 0),
  start_date date not null default current_date,
  expiry_date date not null,
  max_redemptions integer check (max_redemptions is null or max_redemptions >= 1),
  redemptions_count integer not null default 0 check (redemptions_count >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, code)
);

create index if not exists idx_fee_offers_school_active
  on public.fee_offers (school_id, is_active, is_public, expiry_date);

drop trigger if exists trg_fee_offers_updated on public.fee_offers;
create trigger trg_fee_offers_updated
  before update on public.fee_offers
  for each row execute function public.set_updated_at();

alter table public.fee_offers enable row level security;

drop policy if exists service_role_all_fee_offers on public.fee_offers;
create policy service_role_all_fee_offers on public.fee_offers
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 5. Fee Invoices (unique per school_id, student_id, billing_period)
-- ---------------------------------------------------------------------------
create table if not exists public.fee_invoices (
  id text primary key default ('inv_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  student_id text not null,
  student_name text default '',
  class_name text default '',
  billing_period text not null check (billing_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  due_date date not null,
  base_amount_paise bigint not null default 0 check (base_amount_paise >= 0),
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  late_fee_paise bigint not null default 0 check (late_fee_paise >= 0),
  amount_due_paise bigint not null default 0 check (amount_due_paise >= 0),
  amount_paid_paise bigint not null default 0 check (amount_paid_paise >= 0),
  status text not null default 'unpaid' check (status in ('unpaid', 'partial', 'paid', 'void')),
  notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, student_id, billing_period)
);

create index if not exists idx_fee_invoices_school_student
  on public.fee_invoices (school_id, student_id, billing_period);

create index if not exists idx_fee_invoices_school_status
  on public.fee_invoices (school_id, status, billing_period);

drop trigger if exists trg_fee_invoices_updated on public.fee_invoices;
create trigger trg_fee_invoices_updated
  before update on public.fee_invoices
  for each row execute function public.set_updated_at();

alter table public.fee_invoices enable row level security;

drop policy if exists service_role_all_fee_invoices on public.fee_invoices;
create policy service_role_all_fee_invoices on public.fee_invoices
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 6. Fee Payment Submissions (unique idempotency_key per school)
-- ---------------------------------------------------------------------------
create table if not exists public.fee_payment_submissions (
  id text primary key default ('pay_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  student_id text not null,
  student_name text default '',
  class_name text default '',
  idempotency_key text not null,
  selected_invoice_ids text[] not null default '{}',
  selected_periods text[] not null default '{}',
  offer_id text references public.fee_offers(id) on delete set null,
  quoted_base_paise bigint not null default 0 check (quoted_base_paise >= 0),
  quoted_discount_paise bigint not null default 0 check (quoted_discount_paise >= 0),
  submitted_amount_paise bigint not null default 0 check (submitted_amount_paise >= 0),
  verified_amount_paise bigint check (verified_amount_paise is null or verified_amount_paise >= 0),
  payment_mode text not null default 'upi' check (payment_mode in ('upi', 'bank_transfer', 'cash', 'cheque', 'card', 'online')),
  reference_utr text default '',
  proof_url text default '',
  proof_r2_key text default '',
  notes text default '',
  status text not null default 'pending_verification' check (status in ('pending_verification', 'verified', 'rejected')),
  rejection_reason text,
  verified_by_id text,
  verified_by_name text,
  verified_at timestamptz,
  submitted_by_id text,
  submitted_by_name text,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, idempotency_key)
);

create index if not exists idx_fee_submissions_school_status
  on public.fee_payment_submissions (school_id, status, submitted_at desc);

create index if not exists idx_fee_submissions_school_student
  on public.fee_payment_submissions (school_id, student_id, submitted_at desc);

drop trigger if exists trg_fee_submissions_updated on public.fee_payment_submissions;
create trigger trg_fee_submissions_updated
  before update on public.fee_payment_submissions
  for each row execute function public.set_updated_at();

alter table public.fee_payment_submissions enable row level security;

drop policy if exists service_role_all_fee_submissions on public.fee_payment_submissions;
create policy service_role_all_fee_submissions on public.fee_payment_submissions
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 7. Fee Payment Allocations (join submission -> invoice)
-- ---------------------------------------------------------------------------
create table if not exists public.fee_payment_allocations (
  id text primary key default ('alc_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  submission_id text not null references public.fee_payment_submissions(id) on delete restrict,
  invoice_id text not null references public.fee_invoices(id) on delete restrict,
  billing_period text not null check (billing_period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  allocated_paise bigint not null default 0 check (allocated_paise >= 0),
  created_at timestamptz not null default now(),
  unique (submission_id, invoice_id)
);

create index if not exists idx_fee_allocations_school_submission
  on public.fee_payment_allocations (school_id, submission_id);

create index if not exists idx_fee_allocations_school_invoice
  on public.fee_payment_allocations (school_id, invoice_id);

alter table public.fee_payment_allocations enable row level security;

drop policy if exists service_role_all_fee_allocations on public.fee_payment_allocations;
create policy service_role_all_fee_allocations on public.fee_payment_allocations
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 8. Fee Receipts (unique per school_id, receipt_number)
-- ---------------------------------------------------------------------------
create table if not exists public.fee_receipts (
  id text primary key default ('rec_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  receipt_number text not null,
  submission_id text not null references public.fee_payment_submissions(id) on delete restrict,
  student_id text not null,
  student_name text default '',
  class_name text default '',
  amount_paise bigint not null default 0 check (amount_paise >= 0),
  discount_paise bigint not null default 0 check (discount_paise >= 0),
  advance_credit_paise bigint not null default 0 check (advance_credit_paise >= 0),
  payment_mode text not null default 'upi',
  reference_utr text default '',
  issued_by_id text,
  issued_by_name text,
  issued_at timestamptz not null default now(),
  unique (school_id, receipt_number),
  unique (submission_id)
);

create index if not exists idx_fee_receipts_school_student
  on public.fee_receipts (school_id, student_id, issued_at desc);

alter table public.fee_receipts enable row level security;

drop policy if exists service_role_all_fee_receipts on public.fee_receipts;
create policy service_role_all_fee_receipts on public.fee_receipts
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 9. Fee Offer Redemptions
-- ---------------------------------------------------------------------------
create table if not exists public.fee_offer_redemptions (
  id text primary key default ('red_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  offer_id text not null references public.fee_offers(id) on delete restrict,
  student_id text not null,
  submission_id text not null references public.fee_payment_submissions(id) on delete restrict,
  discount_applied_paise bigint not null default 0 check (discount_applied_paise >= 0),
  redeemed_at timestamptz not null default now(),
  unique (offer_id, submission_id)
);

create index if not exists idx_fee_offer_redemptions_lookup
  on public.fee_offer_redemptions (school_id, student_id, offer_id);

alter table public.fee_offer_redemptions enable row level security;

drop policy if exists service_role_all_fee_offer_redemptions on public.fee_offer_redemptions;
create policy service_role_all_fee_offer_redemptions on public.fee_offer_redemptions
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

-- ---------------------------------------------------------------------------
-- 10. Append-Only Fee Ledger Entries (immutable)
-- ---------------------------------------------------------------------------
create table if not exists public.fee_ledger_entries (
  id text primary key default ('led_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  student_id text not null,
  invoice_id text references public.fee_invoices(id) on delete restrict,
  submission_id text references public.fee_payment_submissions(id) on delete restrict,
  receipt_id text references public.fee_receipts(id) on delete restrict,
  entry_type text not null check (entry_type in (
    'invoice_charge', 'payment_verified', 'discount_applied',
    'advance_credit', 'advance_applied', 'late_fee', 'adjustment'
  )),
  amount_paise bigint not null default 0 check (amount_paise >= 0),
  direction text not null check (direction in ('debit', 'credit')),
  description text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists idx_fee_ledger_school_student
  on public.fee_ledger_entries (school_id, student_id, created_at desc);

create index if not exists idx_fee_ledger_school_type
  on public.fee_ledger_entries (school_id, entry_type, created_at desc);

alter table public.fee_ledger_entries enable row level security;

drop policy if exists service_role_all_fee_ledger on public.fee_ledger_entries;
create policy service_role_all_fee_ledger on public.fee_ledger_entries
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

create or replace function public.prevent_fee_ledger_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'fee_ledger_entries is append-only and cannot be modified or deleted';
end;
$$;

drop trigger if exists trg_prevent_fee_ledger_mutation on public.fee_ledger_entries;
create trigger trg_prevent_fee_ledger_mutation
  before update or delete on public.fee_ledger_entries
  for each row execute function public.prevent_fee_ledger_mutation();

-- ---------------------------------------------------------------------------
-- 11. Append-Only Billing Audit Logs (immutable)
-- ---------------------------------------------------------------------------
create table if not exists public.billing_audit_logs (
  id text primary key default ('baud_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null,
  actor_id text not null,
  actor_name text not null,
  actor_role text not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_billing_audit_school_created
  on public.billing_audit_logs (school_id, created_at desc);

create index if not exists idx_billing_audit_entity
  on public.billing_audit_logs (school_id, entity_type, entity_id);

alter table public.billing_audit_logs enable row level security;

drop policy if exists service_role_all_billing_audit on public.billing_audit_logs;
create policy service_role_all_billing_audit on public.billing_audit_logs
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

create or replace function public.prevent_billing_audit_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'billing_audit_logs is append-only and cannot be modified or deleted';
end;
$$;

drop trigger if exists trg_prevent_billing_audit_mutation on public.billing_audit_logs;
create trigger trg_prevent_billing_audit_mutation
  before update or delete on public.billing_audit_logs
  for each row execute function public.prevent_billing_audit_mutation();

-- ---------------------------------------------------------------------------
-- 12. Atomic SECURITY DEFINER RPCs (service_role only)
-- ---------------------------------------------------------------------------

-- 12a. Sequential receipt number generator: RCP-YYYY-000001
create or replace function public.next_receipt_number(p_school_id text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prefix text;
  v_seq bigint;
  v_pad integer;
  v_year text;
begin
  insert into public.billing_settings (school_id, receipt_prefix, receipt_next_seq, receipt_padding)
  values (p_school_id, 'RCP-', 2, 6)
  on conflict (school_id) do update set
    receipt_next_seq = public.billing_settings.receipt_next_seq + 1
  returning
    receipt_prefix,
    receipt_next_seq - 1,
    receipt_padding
  into v_prefix, v_seq, v_pad;

  v_year := to_char(now(), 'YYYY');
  return coalesce(v_prefix, 'RCP-') || v_year || '-' || lpad(v_seq::text, greatest(coalesce(v_pad, 6), 1), '0');
end;
$$;

revoke execute on function public.next_receipt_number(text) from public, anon, authenticated;
grant execute on function public.next_receipt_number(text) to service_role;

-- 12b. Idempotent monthly invoice generator (supports dry-run preview)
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
  v_due_day integer := 10;
  v_due_date date;
  v_enrollment record;
  v_created_count integer := 0;
  v_skipped_count integer := 0;
  v_total_paise bigint := 0;
  v_invoice_id text;
  v_exists boolean;
begin
  v_period := btrim(coalesce(p_period, ''));
  if v_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid billing period "%". Expected YYYY-MM.', p_period;
  end if;

  select due_day_of_month into v_due_day
  from public.billing_settings
  where school_id = p_school_id;

  v_due_day := least(greatest(coalesce(v_due_day, 10), 1), 28);
  v_due_date := to_date(v_period || '-' || lpad(v_due_day::text, 2, '0'), 'YYYY-MM-DD');

  for v_enrollment in
    select *
    from public.student_fee_enrollments
    where school_id = p_school_id
      and is_active = true
      and status = 'active'
      and monthly_fee_paise > 0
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

    v_created_count := v_created_count + 1;
    v_total_paise := v_total_paise + v_enrollment.monthly_fee_paise;

    if not coalesce(p_dry_run, false) then
      insert into public.fee_invoices (
        school_id,
        student_id,
        student_name,
        class_name,
        billing_period,
        due_date,
        base_amount_paise,
        discount_paise,
        late_fee_paise,
        amount_due_paise,
        amount_paid_paise,
        status
      )
      values (
        p_school_id,
        v_enrollment.student_id,
        coalesce(v_enrollment.student_name, ''),
        coalesce(v_enrollment.class_name, ''),
        v_period,
        v_due_date,
        v_enrollment.monthly_fee_paise,
        0,
        0,
        v_enrollment.monthly_fee_paise,
        0,
        'unpaid'
      )
      on conflict (school_id, student_id, billing_period) do nothing
      returning id into v_invoice_id;

      if v_invoice_id is not null then
        insert into public.fee_ledger_entries (
          school_id,
          student_id,
          invoice_id,
          entry_type,
          amount_paise,
          direction,
          description,
          created_by
        )
        values (
          p_school_id,
          v_enrollment.student_id,
          v_invoice_id,
          'invoice_charge',
          v_enrollment.monthly_fee_paise,
          'debit',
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
    )
    values (
      p_school_id, 'system:monthly-billing', 'Monthly Billing Cron', 'system',
      'invoices.monthly_generated', 'fee_invoice_batch', v_period,
      'Automated monthly invoice generation',
      jsonb_build_object(
        'period', v_period,
        'createdCount', v_created_count,
        'skippedCount', v_skipped_count,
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
    'totalPaise', v_total_paise
  );
end;
$$;

revoke execute on function public.generate_monthly_invoices(text, text, boolean) from public, anon, authenticated;
grant execute on function public.generate_monthly_invoices(text, text, boolean) to service_role;

-- 12c. Atomic verify_payment_submission RPC
create or replace function public.verify_payment_submission(
  p_school_id text,
  p_submission_id text,
  p_verified_amount_paise bigint,
  p_actor_id text,
  p_actor_name text,
  p_actor_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub public.fee_payment_submissions%rowtype;
  v_inv public.fee_invoices%rowtype;
  v_remaining bigint;
  v_needed bigint;
  v_alloc bigint;
  v_new_paid bigint;
  v_new_status text;
  v_discount_remaining bigint;
  v_receipt_number text;
  v_receipt_id text;
  v_allocations jsonb := '[]'::jsonb;
  v_total_allocated bigint := 0;
begin
  if p_verified_amount_paise is null or p_verified_amount_paise < 0 then
    raise exception 'Verified amount must be a non-negative integer in paise.';
  end if;

  -- Row-lock submission to prevent double verification races
  select * into v_sub
  from public.fee_payment_submissions
  where school_id = p_school_id and id = p_submission_id
  for update;

  if not found then
    raise exception 'Payment submission % not found.', p_submission_id;
  end if;

  if v_sub.status = 'verified' then
    raise exception 'Payment submission % is already verified.', p_submission_id;
  end if;

  if v_sub.status = 'rejected' then
    raise exception 'Payment submission % was already rejected and cannot be verified.', p_submission_id;
  end if;

  v_remaining := p_verified_amount_paise;
  v_discount_remaining := greatest(coalesce(v_sub.quoted_discount_paise, 0), 0);

  -- Row-lock selected invoices (or all unpaid/partial invoices for student if none explicitly selected)
  for v_inv in
    select *
    from public.fee_invoices
    where school_id = p_school_id
      and student_id = v_sub.student_id
      and status in ('unpaid', 'partial')
      and (
        coalesce(array_length(v_sub.selected_invoice_ids, 1), 0) = 0
        or id = any(v_sub.selected_invoice_ids)
      )
    order by billing_period asc, id asc
    for update
  loop
    exit when v_remaining <= 0 and v_discount_remaining <= 0;

    v_needed := greatest(v_inv.amount_due_paise - v_inv.amount_paid_paise, 0);
    if v_needed <= 0 then
      continue;
    end if;

    v_alloc := least(v_remaining, v_needed);
    v_remaining := v_remaining - v_alloc;

    -- Apply discount credit if quoted discount remains on this submission
    if v_discount_remaining > 0 and v_needed > v_alloc then
      declare
        v_disc_apply bigint;
      begin
        v_disc_apply := least(v_discount_remaining, v_needed - v_alloc);
        v_discount_remaining := v_discount_remaining - v_disc_apply;

        update public.fee_invoices
        set
          discount_paise = discount_paise + v_disc_apply,
          amount_due_paise = greatest(amount_due_paise - v_disc_apply, 0)
        where id = v_inv.id;

        v_inv.amount_due_paise := greatest(v_inv.amount_due_paise - v_disc_apply, 0);

        insert into public.fee_ledger_entries (
          school_id, student_id, invoice_id, submission_id,
          entry_type, amount_paise, direction, description, created_by
        )
        values (
          p_school_id, v_sub.student_id, v_inv.id, v_sub.id,
          'discount_applied', v_disc_apply, 'credit',
          'Offer discount applied to ' || v_inv.billing_period,
          p_actor_id
        );
      end;
    end if;

    v_new_paid := v_inv.amount_paid_paise + v_alloc;
    v_new_status := case
      when v_new_paid >= v_inv.amount_due_paise then 'paid'
      when v_new_paid > 0 then 'partial'
      else 'unpaid'
    end;

    update public.fee_invoices
    set amount_paid_paise = v_new_paid, status = v_new_status
    where id = v_inv.id;

    if v_alloc > 0 then
      insert into public.fee_payment_allocations (
        school_id, submission_id, invoice_id, billing_period, allocated_paise
      )
      values (
        p_school_id, v_sub.id, v_inv.id, v_inv.billing_period, v_alloc
      )
      on conflict (submission_id, invoice_id) do nothing;

      v_total_allocated := v_total_allocated + v_alloc;
      v_allocations := v_allocations || jsonb_build_array(jsonb_build_object(
        'invoiceId', v_inv.id,
        'billingPeriod', v_inv.billing_period,
        'allocatedPaise', v_alloc,
        'status', v_new_status
      ));
    end if;
  end loop;

  -- Generate sequential receipt
  v_receipt_number := public.next_receipt_number(p_school_id);

  insert into public.fee_receipts (
    school_id, receipt_number, submission_id, student_id, student_name, class_name,
    amount_paise, discount_paise, advance_credit_paise,
    payment_mode, reference_utr, issued_by_id, issued_by_name
  )
  values (
    p_school_id, v_receipt_number, v_sub.id, v_sub.student_id,
    coalesce(v_sub.student_name, ''), coalesce(v_sub.class_name, ''),
    p_verified_amount_paise, coalesce(v_sub.quoted_discount_paise, 0), v_remaining,
    v_sub.payment_mode, coalesce(v_sub.reference_utr, ''),
    p_actor_id, p_actor_name
  )
  returning id into v_receipt_id;

  -- Append-only ledger entry for verified payment
  insert into public.fee_ledger_entries (
    school_id, student_id, submission_id, receipt_id,
    entry_type, amount_paise, direction, description, created_by
  )
  values (
    p_school_id, v_sub.student_id, v_sub.id, v_receipt_id,
    'payment_verified', p_verified_amount_paise, 'credit',
    'Verified payment (' || v_receipt_number || ')',
    p_actor_id
  );

  -- Record leftover overpayment as advance_credit
  if v_remaining > 0 then
    insert into public.fee_ledger_entries (
      school_id, student_id, submission_id, receipt_id,
      entry_type, amount_paise, direction, description, created_by
    )
    values (
      p_school_id, v_sub.student_id, v_sub.id, v_receipt_id,
      'advance_credit', v_remaining, 'credit',
      'Advance fee credit from receipt ' || v_receipt_number,
      p_actor_id
    );
  end if;

  -- Record offer redemption if applicable
  if v_sub.offer_id is not null and coalesce(v_sub.quoted_discount_paise, 0) > 0 then
    insert into public.fee_offer_redemptions (
      school_id, offer_id, student_id, submission_id, discount_applied_paise
    )
    values (
      p_school_id, v_sub.offer_id, v_sub.student_id, v_sub.id, v_sub.quoted_discount_paise
    )
    on conflict (offer_id, submission_id) do nothing;

    update public.fee_offers
    set redemptions_count = redemptions_count + 1
    where id = v_sub.offer_id and school_id = p_school_id;
  end if;

  -- Mark submission verified
  update public.fee_payment_submissions
  set
    status = 'verified',
    verified_amount_paise = p_verified_amount_paise,
    verified_by_id = p_actor_id,
    verified_by_name = p_actor_name,
    verified_at = now()
  where id = v_sub.id;

  -- Append-only billing audit log
  insert into public.billing_audit_logs (
    school_id, actor_id, actor_name, actor_role,
    action, entity_type, entity_id, reason, metadata
  )
  values (
    p_school_id, p_actor_id, p_actor_name, p_actor_role,
    'payment.verified', 'fee_payment_submission', v_sub.id,
    'Payment verified and receipt issued',
    jsonb_build_object(
      'receiptId', v_receipt_id,
      'receiptNumber', v_receipt_number,
      'verifiedAmountPaise', p_verified_amount_paise,
      'allocatedPaise', v_total_allocated,
      'advanceCreditPaise', v_remaining
    )
  );

  return jsonb_build_object(
    'submissionId', v_sub.id,
    'studentId', v_sub.student_id,
    'status', 'verified',
    'receiptId', v_receipt_id,
    'receiptNumber', v_receipt_number,
    'verifiedAmountPaise', p_verified_amount_paise,
    'allocatedPaise', v_total_allocated,
    'advanceCreditPaise', v_remaining,
    'allocations', v_allocations
  );
end;
$$;

revoke execute on function public.verify_payment_submission(text, text, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.verify_payment_submission(text, text, bigint, text, text, text) to service_role;

-- 12d. Atomic reject_payment_submission RPC
create or replace function public.reject_payment_submission(
  p_school_id text,
  p_submission_id text,
  p_reason text,
  p_actor_id text,
  p_actor_name text,
  p_actor_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub public.fee_payment_submissions%rowtype;
  v_clean_reason text;
begin
  v_clean_reason := btrim(coalesce(p_reason, ''));
  if v_clean_reason = '' then
    raise exception 'Rejection reason is required.';
  end if;

  select * into v_sub
  from public.fee_payment_submissions
  where school_id = p_school_id and id = p_submission_id
  for update;

  if not found then
    raise exception 'Payment submission % not found.', p_submission_id;
  end if;

  if v_sub.status = 'verified' then
    raise exception 'Payment submission % is already verified and cannot be rejected.', p_submission_id;
  end if;

  if v_sub.status = 'rejected' then
    raise exception 'Payment submission % is already rejected.', p_submission_id;
  end if;

  update public.fee_payment_submissions
  set
    status = 'rejected',
    rejection_reason = v_clean_reason,
    verified_by_id = p_actor_id,
    verified_by_name = p_actor_name,
    verified_at = now()
  where id = v_sub.id;

  insert into public.billing_audit_logs (
    school_id, actor_id, actor_name, actor_role,
    action, entity_type, entity_id, reason, metadata
  )
  values (
    p_school_id, p_actor_id, p_actor_name, p_actor_role,
    'payment.rejected', 'fee_payment_submission', v_sub.id,
    v_clean_reason,
    jsonb_build_object(
      'studentId', v_sub.student_id,
      'submittedAmountPaise', v_sub.submitted_amount_paise
    )
  );

  return jsonb_build_object(
    'submissionId', v_sub.id,
    'studentId', v_sub.student_id,
    'status', 'rejected',
    'reason', v_clean_reason
  );
end;
$$;

revoke execute on function public.reject_payment_submission(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.reject_payment_submission(text, text, text, text, text, text) to service_role;
