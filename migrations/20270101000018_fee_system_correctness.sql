-- Generated from supabase/migrations/0018_fee_system_correctness.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive Migration 0018: fee system correctness
-- Depends on 0012 (fee tables) and 0017 (fee history). Run 0017 first;
-- this file fails loudly if history tables are absent rather than
-- silently repricing. Additive: no table/column/data deletion. The only
-- dropped objects are over-broad unique/check constraints replaced by
-- student-scoped / expanded equivalents (data preserved).
-- Explicit per-month allocation is required. Excess stays identifiable
-- unallocated/advance. Refund/reversal are compensating append-only rows.
-- NOT run against production by this change. Rollback: docs/fee-0018-rollback.sql
-- Safe to rerun (idempotent guards throughout).
-- =============================================================================
create extension if not exists "pgcrypto" with schema extensions cascade;

do $$ begin
  if to_regclass('public.class_fee_history') is null
     or to_regclass('public.student_month_fee_overrides') is null
     or to_regclass('public.fee_payment_submissions') is null then
    raise exception 'Migration 0018 requires 0012 and 0017 first.';
  end if;
end $$;

-- 1. Additive columns -------------------------------------------------------
alter table public.fee_invoices add column if not exists invoice_kind text not null default 'monthly';
alter table public.fee_invoices add column if not exists original_base_amount_paise bigint;
alter table public.fee_invoices add column if not exists class_name_at_period text;
alter table public.fee_invoices add column if not exists section_at_period text;
update public.fee_invoices set invoice_kind = case
  when notes like '%[OPENING_BALANCE]%' then 'opening_balance'
  when notes like '%[ADJUSTMENT]%' then 'adjustment' else 'monthly' end
where invoice_kind = 'monthly' and (notes like '%[OPENING_BALANCE]%' or notes like '%[ADJUSTMENT]%');
update public.fee_invoices set original_base_amount_paise = base_amount_paise
where original_base_amount_paise is null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='fee_invoices_kind_check') then
    alter table public.fee_invoices add constraint fee_invoices_kind_check
      check (invoice_kind in ('monthly','opening_balance','adjustment','legacy'));
  end if;
end $$;

alter table public.fee_payment_submissions add column if not exists requested_allocations jsonb not null default '[]'::jsonb;
alter table public.fee_payment_submissions add column if not exists unallocated_paise bigint not null default 0 check (unallocated_paise >= 0);
alter table public.fee_payment_submissions add column if not exists refunded_paise bigint not null default 0 check (refunded_paise >= 0);
alter table public.fee_payment_submissions add column if not exists reversed_paise bigint not null default 0 check (reversed_paise >= 0);
alter table public.fee_payment_submissions add column if not exists source text not null default 'portal';

alter table public.fee_payment_allocations add column if not exists allocation_kind text not null default 'payment';
alter table public.fee_payment_allocations add column if not exists reversal_of_allocation_id text;
alter table public.fee_payment_allocations add column if not exists student_id text;
update public.fee_payment_allocations a set student_id = s.student_id
from public.fee_payment_submissions s where s.id = a.submission_id and a.student_id is null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='fee_allocations_kind_check') then
    alter table public.fee_payment_allocations add constraint fee_allocations_kind_check
      check (allocation_kind in ('payment','advance_applied','reversal','refund'));
  end if;
end $$;

alter table public.fee_ledger_entries add column if not exists billing_period text;
alter table public.fee_ledger_entries add column if not exists idempotency_key text;
alter table public.class_fee_history add column if not exists idempotency_key text;
alter table public.student_special_fee_history add column if not exists idempotency_key text;
alter table public.student_month_fee_overrides add column if not exists idempotency_key text;
alter table public.fee_receipts add column if not exists allocations jsonb not null default '[]'::jsonb;
alter table public.fee_receipts add column if not exists unallocated_paise bigint not null default 0;

-- Expand status / entry-type checks; replace school-wide idempotency unique
-- with school+student scope (same key for another student must not leak).
do $$ declare c record; begin
  for c in select conname, conrelid::regclass::text as tbl, pg_get_constraintdef(oid) as def
           from pg_constraint where contype in ('c','u')
             and conrelid in ('public.fee_payment_submissions'::regclass,'public.fee_ledger_entries'::regclass,'public.fee_payment_allocations'::regclass)
  loop
    if c.tbl like '%fee_payment_submissions' and c.def like '%pending_verification%' then
      execute format('alter table %s drop constraint %I', c.tbl, c.conname);
    elsif c.tbl like '%fee_payment_submissions' and c.def like '%UNIQUE%school_id%idempotency_key%' and c.def not like '%student_id%' then
      execute format('alter table %s drop constraint %I', c.tbl, c.conname);
    elsif c.tbl like '%fee_ledger_entries' and c.def like '%invoice_charge%' then
      execute format('alter table %s drop constraint %I', c.tbl, c.conname);
    elsif c.tbl like '%fee_payment_allocations' and c.def like '%UNIQUE%submission_id%invoice_id%' then
      execute format('alter table %s drop constraint %I', c.tbl, c.conname);
    end if;
  end loop;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='fee_submissions_status_check_v2') then
    alter table public.fee_payment_submissions add constraint fee_submissions_status_check_v2
      check (status in ('pending_verification','verified','rejected','reversed','refunded','partially_refunded','partially_reversed'));
  end if;
  if not exists (select 1 from pg_constraint where conname='fee_submissions_idempotency_student_unique') then
    alter table public.fee_payment_submissions add constraint fee_submissions_idempotency_student_unique
      unique (school_id, student_id, idempotency_key);
  end if;
  if not exists (select 1 from pg_constraint where conname='fee_ledger_entry_type_check_v2') then
    alter table public.fee_ledger_entries add constraint fee_ledger_entry_type_check_v2
      check (entry_type in ('invoice_charge','payment_verified','discount_applied','advance_credit','advance_applied','late_fee','adjustment','payment_reversal','refund','opening_balance'));
  end if;
end $$;

-- Idempotency registry for admin operations (verify/advance/reverse/fee-change/counter/adjustment)
create table if not exists public.fee_operations (
  id text primary key default ('fop_' || encode(gen_random_bytes(8), 'hex')),
  school_id text not null, operation text not null, idempotency_key text not null,
  student_id text, actor_id text, result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (school_id, operation, idempotency_key)
);
alter table public.fee_operations enable row level security;
drop policy if exists service_role_all_fee_operations on public.fee_operations;
create policy service_role_all_fee_operations on public.fee_operations
  for all using (public.current_jwt_role() = 'service_role') with check (public.current_jwt_role() = 'service_role');

create unique index if not exists uq_class_fee_history_idem on public.class_fee_history (school_id, idempotency_key) where idempotency_key is not null;
create unique index if not exists uq_special_fee_history_idem on public.student_special_fee_history (school_id, idempotency_key) where idempotency_key is not null;
create unique index if not exists uq_month_override_idem on public.student_month_fee_overrides (school_id, idempotency_key) where idempotency_key is not null;
create unique index if not exists uq_fee_ledger_idem on public.fee_ledger_entries (school_id, idempotency_key) where idempotency_key is not null;
create index if not exists idx_fee_alloc_tenant_student_period on public.fee_payment_allocations (school_id, student_id, billing_period);
create index if not exists idx_fee_submissions_utr on public.fee_payment_submissions (school_id, upper(btrim(reference_utr))) where btrim(coalesce(reference_utr,'')) <> '';
-- Monthly uniqueness only; non-month rows must not occupy a fake period slot.
do $$ declare c record; begin
  for c in select conname, pg_get_constraintdef(oid) def from pg_constraint
    where conrelid='public.fee_invoices'::regclass and contype='u' loop
    if c.def like '%UNIQUE%school_id%student_id%billing_period%' then
      execute format('alter table public.fee_invoices drop constraint %I', c.conname);
    end if;
  end loop;
end $$;
create unique index if not exists uq_fee_invoices_monthly_period
  on public.fee_invoices (school_id, student_id, billing_period) where invoice_kind='monthly';
create index if not exists idx_fee_invoices_kind on public.fee_invoices (school_id, student_id, invoice_kind, billing_period);
create index if not exists idx_fee_ledger_submission_type on public.fee_ledger_entries (school_id, submission_id, entry_type);

-- 2. Tenant integrity triggers ---------------------------------------------
create or replace function public.validate_fee_allocation_tenant() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sub record; v_inv record;
begin
  select school_id, student_id into v_sub from public.fee_payment_submissions where id = new.submission_id;
  select school_id, student_id, billing_period, invoice_kind, status into v_inv from public.fee_invoices where id = new.invoice_id;
  if v_sub is null or v_inv is null then raise exception 'Allocation references missing submission/invoice.'; end if;
  if v_sub.school_id <> new.school_id or v_inv.school_id <> new.school_id
     or v_sub.student_id <> v_inv.student_id then
    raise exception 'Allocation tenant/student mismatch.';
  end if;
  if new.student_id is not null and new.student_id <> v_sub.student_id then
    raise exception 'Allocation student mismatch.';
  end if;
  new.student_id := v_sub.student_id;
  if v_inv.invoice_kind <> 'monthly' then raise exception 'Allocations may only target monthly invoices.'; end if;
  if v_inv.billing_period <> new.billing_period then raise exception 'Allocation period does not match invoice period.'; end if;
  if new.allocated_paise <= 0 then raise exception 'Allocation amount must be positive.'; end if;
  return new;
end $$;
drop trigger if exists trg_validate_fee_allocation_tenant on public.fee_payment_allocations;
create trigger trg_validate_fee_allocation_tenant before insert on public.fee_payment_allocations
  for each row execute function public.validate_fee_allocation_tenant();

create or replace function public.validate_fee_ledger_tenant() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v record;
begin
  if new.invoice_id is not null then
    select school_id, student_id into v from public.fee_invoices where id = new.invoice_id;
    if v is null or v.school_id <> new.school_id or v.student_id <> new.student_id then
      raise exception 'Ledger invoice tenant/student mismatch.'; end if;
  end if;
  if new.submission_id is not null then
    select school_id, student_id into v from public.fee_payment_submissions where id = new.submission_id;
    if v is null or v.school_id <> new.school_id or v.student_id <> new.student_id then
      raise exception 'Ledger submission tenant/student mismatch.'; end if;
  end if;
  if new.receipt_id is not null then
    select school_id, student_id into v from public.fee_receipts where id = new.receipt_id;
    if v is null or v.school_id <> new.school_id or v.student_id <> new.student_id then
      raise exception 'Ledger receipt tenant/student mismatch.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_validate_fee_ledger_tenant on public.fee_ledger_entries;
create trigger trg_validate_fee_ledger_tenant before insert on public.fee_ledger_entries
  for each row execute function public.validate_fee_ledger_tenant();

-- Allocations are append-only too (compensating rows, never edits).
drop trigger if exists trg_prevent_fee_allocation_mutation on public.fee_payment_allocations;
create trigger trg_prevent_fee_allocation_mutation before update or delete on public.fee_payment_allocations
  for each row execute function public.prevent_fee_ledger_mutation();

-- 3. resolve_fee_paise: empty class matches nothing; section-specific wins --
create or replace function public.resolve_fee_paise(
  p_school_id text, p_student_id text, p_class_name text, p_section text,
  p_period text, p_current_period text,
  p_invoice_base_paise bigint default null, p_current_fee_paise bigint default null
) returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_fee bigint;
begin
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Invalid billing period "%".', p_period; end if;
  select monthly_fee_paise into v_fee from public.student_month_fee_overrides
   where school_id=p_school_id and student_id=p_student_id and billing_period=p_period
   order by created_at desc, id desc limit 1;
  if found then return v_fee; end if;
  select monthly_fee_paise into v_fee from public.student_special_fee_history
   where school_id=p_school_id and student_id=p_student_id
     and effective_from_period<=p_period and (effective_to_period is null or effective_to_period>=p_period)
   order by effective_from_period desc, created_at desc, id desc limit 1;
  if found then return v_fee; end if;
  if btrim(coalesce(p_class_name,'')) <> '' then
    select monthly_fee_paise into v_fee from public.class_fee_history
     where school_id=p_school_id
       and lower(btrim(class_name))=lower(btrim(p_class_name))
       and (btrim(section)='' or lower(btrim(section))=lower(btrim(coalesce(p_section,''))))
       and effective_from_period<=p_period and (effective_to_period is null or effective_to_period>=p_period)
     order by (case when btrim(section)='' then 1 else 0 end), effective_from_period desc, created_at desc, id desc
     limit 1;
    if found then return v_fee; end if;
  end if;
  if p_invoice_base_paise is not null then return p_invoice_base_paise; end if;
  if p_period>=p_current_period and p_current_fee_paise is not null
     and not exists (select 1 from public.student_special_fee_history
       where school_id=p_school_id and student_id=p_student_id
         and effective_to_period is not null and effective_to_period<p_period
         and effective_from_period<=p_period) then
    return p_current_fee_paise;
  end if;
  return null;
end $$;
revoke execute on function public.resolve_fee_paise(text,text,text,text,text,text,bigint,bigint) from public, anon, authenticated;
grant execute on function public.resolve_fee_paise(text,text,text,text,text,text,bigint,bigint) to service_role;

-- Helpers --------------------------------------------------------------------
create or replace function public.fee_allocated_for_invoice(p_invoice_id text) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(case when allocation_kind in ('reversal','refund') then -allocated_paise else allocated_paise end),0)
  from public.fee_payment_allocations where invoice_id = p_invoice_id;
$$;
create or replace function public.fee_refresh_invoice_cache(p_invoice_id text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_paid bigint; v_due bigint;
begin
  v_paid := greatest(public.fee_allocated_for_invoice(p_invoice_id), 0);
  select amount_due_paise into v_due from public.fee_invoices where id=p_invoice_id;
  update public.fee_invoices set amount_paid_paise=v_paid,
    status = case when status='void' then 'void' when v_paid>=v_due then 'paid' when v_paid>0 then 'partial' else 'unpaid' end
  where id=p_invoice_id;
end $$;
revoke execute on function public.fee_allocated_for_invoice(text) from public, anon, authenticated;
revoke execute on function public.fee_refresh_invoice_cache(text) from public, anon, authenticated;
grant execute on function public.fee_allocated_for_invoice(text) to service_role;
grant execute on function public.fee_refresh_invoice_cache(text) to service_role;

-- Validate + apply explicit allocations to monthly invoices (shared core).
-- p_sign: +1 payment/advance, -1 reversal/refund compensating rows.
create or replace function public.fee_apply_allocations(
  p_school_id text, p_student_id text, p_submission_id text, p_allocations jsonb,
  p_kind text, p_actor_id text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_item jsonb; v_period text; v_amount bigint; v_inv public.fee_invoices%rowtype;
        v_existing bigint; v_out jsonb := '[]'::jsonb; v_alloc_id text;
begin
  if p_allocations is null or jsonb_typeof(p_allocations) <> 'array' then
    raise exception 'Explicit per-month allocations are required.';
  end if;
  for v_item in select * from jsonb_array_elements(p_allocations) loop
    v_period := btrim(coalesce(v_item->>'period', v_item->>'billingPeriod',''));
    v_amount := coalesce((v_item->>'amountPaise')::bigint, (v_item->>'allocatedPaise')::bigint, 0);
    if v_period !~ '^\d{4}-(0[1-9]|1[0-2])$' or v_amount <= 0 then
      raise exception 'Each allocation needs a YYYY-MM period and positive integer paise.';
    end if;
    select * into v_inv from public.fee_invoices
     where school_id=p_school_id and student_id=p_student_id and billing_period=v_period
       and invoice_kind='monthly' for update;
    if not found then raise exception 'No monthly invoice materialised for %; materialise exact month first.', v_period; end if;
    if v_inv.status='void' then raise exception 'Invoice for % is void and cannot be allocated.', v_period; end if;
    v_existing := public.fee_allocated_for_invoice(v_inv.id);
    if p_kind in ('payment','advance_applied') and v_amount > greatest(v_inv.amount_due_paise - v_existing, 0) then
      raise exception 'Allocation for % exceeds that month outstanding; excess must stay unallocated/advance.', v_period;
    end if;
    if p_kind in ('reversal','refund') and v_amount > v_existing then
      raise exception 'Reversal/refund for % exceeds allocated amount for that month.', v_period;
    end if;
    insert into public.fee_payment_allocations (school_id, submission_id, invoice_id, billing_period, allocated_paise, allocation_kind, student_id)
    values (p_school_id, p_submission_id, v_inv.id, v_period, v_amount, p_kind, p_student_id)
    returning id into v_alloc_id;
    perform public.fee_refresh_invoice_cache(v_inv.id);
    v_out := v_out || jsonb_build_array(jsonb_build_object('id',v_alloc_id,'invoiceId',v_inv.id,'billingPeriod',v_period,'allocatedPaise',v_amount,'kind',p_kind));
  end loop;
  return v_out;
end $$;
revoke execute on function public.fee_apply_allocations(text,text,text,jsonb,text,text) from public, anon, authenticated;
grant execute on function public.fee_apply_allocations(text,text,text,jsonb,text,text) to service_role;

create or replace function public.fee_allocations_total(p_allocations jsonb) returns bigint
language sql immutable as $$
  select coalesce(sum(coalesce((x->>'amountPaise')::bigint,(x->>'allocatedPaise')::bigint,0)),0)
  from jsonb_array_elements(coalesce(p_allocations,'[]'::jsonb)) x;
$$;

-- 4. verify v2: explicit allocations only ------------------------------------
create or replace function public.verify_payment_submission_v2(
  p_school_id text, p_submission_id text, p_verified_amount_paise bigint,
  p_allocations jsonb, p_allow_unallocated_only boolean,
  p_actor_id text, p_actor_name text, p_actor_role text, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sub public.fee_payment_submissions%rowtype; v_total bigint; v_unalloc bigint;
  v_receipt_number text; v_receipt_id text; v_allocs jsonb; v_result jsonb; v_existing jsonb;
  v_discount bigint; v_item jsonb; v_inv public.fee_invoices%rowtype; v_disc_apply bigint; v_needed bigint;
begin
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    select result into v_existing from public.fee_operations
     where school_id=p_school_id and operation='verify' and idempotency_key=p_idempotency_key;
    if found then return v_existing || jsonb_build_object('idempotentReplay', true); end if;
  end if;
  if p_verified_amount_paise is null or p_verified_amount_paise <= 0 then
    raise exception 'Verified amount must be a positive integer in paise.'; end if;
  select * into v_sub from public.fee_payment_submissions
   where school_id=p_school_id and id=p_submission_id for update;
  if not found then raise exception 'Payment submission % not found.', p_submission_id; end if;
  if v_sub.status='verified' then raise exception 'Payment submission % is already verified.', p_submission_id; end if;
  if v_sub.status<>'pending_verification' then raise exception 'Payment submission % cannot be verified from status %.', p_submission_id, v_sub.status; end if;
  if btrim(coalesce(v_sub.reference_utr,''))<>'' and exists (
    select 1 from public.fee_payment_submissions o where o.school_id=p_school_id and o.id<>v_sub.id
      and upper(btrim(o.reference_utr))=upper(btrim(v_sub.reference_utr))
      and o.status in ('verified','partially_refunded','partially_reversed')) then
    raise exception 'Duplicate UTR already verified on another submission.';
  end if;
  v_total := public.fee_allocations_total(p_allocations);
  if coalesce(jsonb_array_length(coalesce(p_allocations,'[]'::jsonb)),0)=0 and not coalesce(p_allow_unallocated_only,false) then
    raise exception 'Explicit per-month allocation amounts are required; empty selection never allocates to all unpaid months.';
  end if;
  if v_total > p_verified_amount_paise then raise exception 'Allocations exceed verified amount.'; end if;
  -- Allocated months must be within payer-selected months when stated.
  if coalesce(array_length(v_sub.selected_periods,1),0)>0 then
    for v_item in select * from jsonb_array_elements(coalesce(p_allocations,'[]'::jsonb)) loop
      if not (coalesce(v_item->>'period',v_item->>'billingPeriod') = any(v_sub.selected_periods)) then
        raise exception 'Allocation month % was not selected by the payer.', coalesce(v_item->>'period',v_item->>'billingPeriod');
      end if;
    end loop;
  end if;
  v_unalloc := p_verified_amount_paise - v_total;
  -- Existing quoted discount preserved: applied only to allocated months,
  -- capped at remaining need after allocation, never inventing discount.
  v_discount := greatest(coalesce(v_sub.quoted_discount_paise,0),0);
  if v_discount > 0 then
    for v_item in select * from jsonb_array_elements(coalesce(p_allocations,'[]'::jsonb)) loop
      exit when v_discount<=0;
      select * into v_inv from public.fee_invoices where school_id=p_school_id and student_id=v_sub.student_id
        and billing_period=coalesce(v_item->>'period',v_item->>'billingPeriod') and invoice_kind='monthly' for update;
      if found and v_inv.status<>'void' then
        v_needed := greatest(v_inv.amount_due_paise - public.fee_allocated_for_invoice(v_inv.id)
                    - coalesce((v_item->>'amountPaise')::bigint,(v_item->>'allocatedPaise')::bigint,0), 0);
        v_disc_apply := least(v_discount, v_needed);
        if v_disc_apply>0 then
          update public.fee_invoices set discount_paise=discount_paise+v_disc_apply,
            amount_due_paise=greatest(amount_due_paise-v_disc_apply,0) where id=v_inv.id;
          insert into public.fee_ledger_entries (school_id,student_id,invoice_id,submission_id,entry_type,amount_paise,direction,description,created_by,billing_period)
          values (p_school_id,v_sub.student_id,v_inv.id,v_sub.id,'discount_applied',v_disc_apply,'credit','Offer discount applied to '||v_inv.billing_period,p_actor_id,v_inv.billing_period);
          v_discount := v_discount - v_disc_apply;
        end if;
      end if;
    end loop;
  end if;
  v_allocs := public.fee_apply_allocations(p_school_id, v_sub.student_id, v_sub.id, coalesce(p_allocations,'[]'::jsonb), 'payment', p_actor_id);
  v_receipt_number := public.next_receipt_number(p_school_id);
  insert into public.fee_receipts (school_id,receipt_number,submission_id,student_id,student_name,class_name,amount_paise,discount_paise,advance_credit_paise,payment_mode,reference_utr,issued_by_id,issued_by_name,allocations,unallocated_paise)
  values (p_school_id,v_receipt_number,v_sub.id,v_sub.student_id,coalesce(v_sub.student_name,''),coalesce(v_sub.class_name,''),
    p_verified_amount_paise, greatest(coalesce(v_sub.quoted_discount_paise,0)-v_discount,0), v_unalloc,
    v_sub.payment_mode, coalesce(v_sub.reference_utr,''), p_actor_id, p_actor_name, coalesce(p_allocations,'[]'::jsonb), v_unalloc)
  returning id into v_receipt_id;
  insert into public.fee_ledger_entries (school_id,student_id,submission_id,receipt_id,entry_type,amount_paise,direction,description,created_by)
  values (p_school_id,v_sub.student_id,v_sub.id,v_receipt_id,'payment_verified',p_verified_amount_paise,'credit','Verified payment ('||v_receipt_number||')',p_actor_id);
  if v_unalloc>0 then
    insert into public.fee_ledger_entries (school_id,student_id,submission_id,receipt_id,entry_type,amount_paise,direction,description,created_by)
    values (p_school_id,v_sub.student_id,v_sub.id,v_receipt_id,'advance_credit',v_unalloc,'credit','Unallocated advance from receipt '||v_receipt_number||'; apply explicitly to a month',p_actor_id);
  end if;
  if v_sub.offer_id is not null and coalesce(v_sub.quoted_discount_paise,0)>0 then
    insert into public.fee_offer_redemptions (school_id,offer_id,student_id,submission_id,discount_applied_paise)
    values (p_school_id,v_sub.offer_id,v_sub.student_id,v_sub.id,greatest(coalesce(v_sub.quoted_discount_paise,0)-v_discount,0))
    on conflict (offer_id,submission_id) do nothing;
    if found then update public.fee_offers set redemptions_count=redemptions_count+1 where id=v_sub.offer_id and school_id=p_school_id; end if;
  end if;
  update public.fee_payment_submissions set status='verified', verified_amount_paise=p_verified_amount_paise,
    unallocated_paise=v_unalloc, requested_allocations=coalesce(p_allocations,'[]'::jsonb),
    verified_by_id=p_actor_id, verified_by_name=p_actor_name, verified_at=now() where id=v_sub.id;
  v_result := jsonb_build_object('submissionId',v_sub.id,'studentId',v_sub.student_id,'status','verified',
    'receiptId',v_receipt_id,'receiptNumber',v_receipt_number,'verifiedAmountPaise',p_verified_amount_paise,
    'allocatedPaise',v_total,'advanceCreditPaise',v_unalloc,'unallocatedPaise',v_unalloc,'allocations',v_allocs);
  insert into public.billing_audit_logs (school_id,actor_id,actor_name,actor_role,action,entity_type,entity_id,reason,metadata)
  values (p_school_id,p_actor_id,p_actor_name,p_actor_role,'payment.verified','fee_payment_submission',v_sub.id,'Payment verified with explicit month allocations',v_result);
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    insert into public.fee_operations (school_id,operation,idempotency_key,student_id,actor_id,result)
    values (p_school_id,'verify',p_idempotency_key,v_sub.student_id,p_actor_id,v_result)
    on conflict (school_id,operation,idempotency_key) do nothing;
  end if;
  return v_result;
end $$;
revoke execute on function public.verify_payment_submission_v2(text,text,bigint,jsonb,boolean,text,text,text,text) from public, anon, authenticated;
grant execute on function public.verify_payment_submission_v2(text,text,bigint,jsonb,boolean,text,text,text,text) to service_role;

-- Old verify RPC is unsafe (empty selection allocated all unpaid): disable.
create or replace function public.verify_payment_submission(
  p_school_id text, p_submission_id text, p_verified_amount_paise bigint,
  p_actor_id text, p_actor_name text, p_actor_role text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin raise exception 'verify_payment_submission is retired; use verify_payment_submission_v2 with explicit per-month allocations.'; end $$;
revoke execute on function public.verify_payment_submission(text,text,bigint,text,text,text) from public, anon, authenticated;
grant execute on function public.verify_payment_submission(text,text,bigint,text,text,text) to service_role;

-- 5. Explicit advance application --------------------------------------------
create or replace function public.apply_advance_payment(
  p_school_id text, p_student_id text, p_source_submission_id text, p_allocations jsonb,
  p_reason text, p_actor_id text, p_actor_name text, p_actor_role text, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sub public.fee_payment_submissions%rowtype; v_total bigint; v_allocs jsonb; v_result jsonb; v_existing jsonb; v_item jsonb;
begin
  if btrim(coalesce(p_reason,''))='' then raise exception 'Reason is required to apply advance.'; end if;
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    select result into v_existing from public.fee_operations where school_id=p_school_id and operation='apply_advance' and idempotency_key=p_idempotency_key;
    if found then return v_existing || jsonb_build_object('idempotentReplay',true); end if;
  end if;
  select * into v_sub from public.fee_payment_submissions where school_id=p_school_id and id=p_source_submission_id and student_id=p_student_id for update;
  if not found then raise exception 'Source payment not found for this student.'; end if;
  if v_sub.status not in ('verified','partially_refunded','partially_reversed') then raise exception 'Advance can only be applied from a verified payment.'; end if;
  v_total := public.fee_allocations_total(p_allocations);
  if v_total<=0 then raise exception 'Explicit per-month allocations are required.'; end if;
  if v_total > v_sub.unallocated_paise then raise exception 'Allocations exceed unallocated advance for this payment.'; end if;
  v_allocs := public.fee_apply_allocations(p_school_id,p_student_id,v_sub.id,p_allocations,'advance_applied',p_actor_id);
  for v_item in select * from jsonb_array_elements(p_allocations) loop
    insert into public.fee_ledger_entries (school_id,student_id,submission_id,entry_type,amount_paise,direction,description,created_by,billing_period)
    values (p_school_id,p_student_id,v_sub.id,'advance_applied',coalesce((v_item->>'amountPaise')::bigint,(v_item->>'allocatedPaise')::bigint),'credit','Advance applied: '||p_reason,p_actor_id,coalesce(v_item->>'period',v_item->>'billingPeriod'));
  end loop;
  update public.fee_payment_submissions set unallocated_paise=unallocated_paise-v_total where id=v_sub.id;
  v_result := jsonb_build_object('studentId',p_student_id,'sourceSubmissionId',v_sub.id,'appliedPaise',v_total,
    'remainingUnallocatedPaise',v_sub.unallocated_paise-v_total,'allocations',v_allocs);
  insert into public.billing_audit_logs (school_id,actor_id,actor_name,actor_role,action,entity_type,entity_id,reason,metadata)
  values (p_school_id,p_actor_id,p_actor_name,p_actor_role,'payment.advance_applied','fee_payment_submission',v_sub.id,p_reason,v_result);
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    insert into public.fee_operations (school_id,operation,idempotency_key,student_id,actor_id,result)
    values (p_school_id,'apply_advance',p_idempotency_key,p_student_id,p_actor_id,v_result) on conflict do nothing;
  end if;
  return v_result;
end $$;
revoke execute on function public.apply_advance_payment(text,text,text,jsonb,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.apply_advance_payment(text,text,text,jsonb,text,text,text,text,text) to service_role;

-- 6. Refund / reversal (compensating, append-only) ----------------------------
create or replace function public.reverse_or_refund_payment(
  p_school_id text, p_submission_id text, p_amount_paise bigint, p_kind text,
  p_allocations jsonb, p_unallocated_paise bigint, p_reason text,
  p_actor_id text, p_actor_name text, p_actor_role text, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sub public.fee_payment_submissions%rowtype; v_total bigint; v_allocs jsonb; v_result jsonb; v_existing jsonb;
  v_new_refunded bigint; v_new_reversed bigint; v_status text;
begin
  if p_kind not in ('reversal','refund') then raise exception 'Kind must be reversal or refund.'; end if;
  if btrim(coalesce(p_reason,''))='' then raise exception 'Reason is required for refund/reversal.'; end if;
  if p_amount_paise is null or p_amount_paise<=0 then raise exception 'Amount must be positive integer paise.'; end if;
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    select result into v_existing from public.fee_operations where school_id=p_school_id and operation=p_kind and idempotency_key=p_idempotency_key;
    if found then return v_existing || jsonb_build_object('idempotentReplay',true); end if;
  end if;
  select * into v_sub from public.fee_payment_submissions where school_id=p_school_id and id=p_submission_id for update;
  if not found then raise exception 'Payment submission not found.'; end if;
  if v_sub.status not in ('verified','partially_refunded','partially_reversed') then
    raise exception 'Only a verified payment can be refunded/reversed.'; end if;
  if p_amount_paise > coalesce(v_sub.verified_amount_paise,0) - v_sub.refunded_paise - v_sub.reversed_paise then
    raise exception 'Amount exceeds remaining verified amount.'; end if;
  v_total := public.fee_allocations_total(coalesce(p_allocations,'[]'::jsonb));
  if v_total + coalesce(p_unallocated_paise,0) <> p_amount_paise then
    raise exception 'Allocations plus unallocated portion must equal the refund/reversal amount exactly.';
  end if;
  if coalesce(p_unallocated_paise,0) > v_sub.unallocated_paise then
    raise exception 'Unallocated portion exceeds unallocated advance.'; end if;
  v_allocs := public.fee_apply_allocations(p_school_id,v_sub.student_id,v_sub.id,coalesce(p_allocations,'[]'::jsonb),p_kind,p_actor_id);
  insert into public.fee_ledger_entries (school_id,student_id,submission_id,entry_type,amount_paise,direction,description,created_by)
  values (p_school_id,v_sub.student_id,v_sub.id,case when p_kind='refund' then 'refund' else 'payment_reversal' end,
    p_amount_paise,'debit',initcap(p_kind)||': '||p_reason,p_actor_id);
  v_new_refunded := v_sub.refunded_paise + case when p_kind='refund' then p_amount_paise else 0 end;
  v_new_reversed := v_sub.reversed_paise + case when p_kind='reversal' then p_amount_paise else 0 end;
  v_status := case
    when v_new_refunded+v_new_reversed >= coalesce(v_sub.verified_amount_paise,0) and v_new_refunded>0 then 'refunded'
    when v_new_refunded+v_new_reversed >= coalesce(v_sub.verified_amount_paise,0) then 'reversed'
    when v_new_refunded>0 then 'partially_refunded' else 'partially_reversed' end;
  update public.fee_payment_submissions set refunded_paise=v_new_refunded, reversed_paise=v_new_reversed,
    unallocated_paise=unallocated_paise-coalesce(p_unallocated_paise,0), status=v_status where id=v_sub.id;
  v_result := jsonb_build_object('submissionId',v_sub.id,'studentId',v_sub.student_id,'kind',p_kind,'amountPaise',p_amount_paise,
    'status',v_status,'refundedPaise',v_new_refunded,'reversedPaise',v_new_reversed,'allocations',v_allocs);
  insert into public.billing_audit_logs (school_id,actor_id,actor_name,actor_role,action,entity_type,entity_id,reason,metadata)
  values (p_school_id,p_actor_id,p_actor_name,p_actor_role,'payment.'||p_kind,'fee_payment_submission',v_sub.id,p_reason,v_result);
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    insert into public.fee_operations (school_id,operation,idempotency_key,student_id,actor_id,result)
    values (p_school_id,p_kind,p_idempotency_key,v_sub.student_id,p_actor_id,v_result) on conflict do nothing;
  end if;
  return v_result;
end $$;
revoke execute on function public.reverse_or_refund_payment(text,text,bigint,text,jsonb,bigint,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.reverse_or_refund_payment(text,text,bigint,text,jsonb,bigint,text,text,text,text,text) to service_role;

-- 7. Atomic fee change ---------------------------------------------------------
create or replace function public.apply_fee_change_v2(
  p_school_id text, p_student_id text, p_scope text, p_monthly_fee_paise bigint,
  p_periods text[], p_effective_from text, p_effective_to text,
  p_class_name text, p_section text, p_reason text,
  p_actor_id text, p_actor_name text, p_actor_role text, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ids text[] := '{}'; v_id text; v_period text; v_result jsonb; v_existing jsonb;
  v_affected text[]; v_inv record; v_fee bigint; v_due bigint; v_from text; v_to text;
begin
  if p_scope not in ('month','special','class') then raise exception 'Invalid fee change scope.'; end if;
  if p_monthly_fee_paise is null or p_monthly_fee_paise<0 then raise exception 'Fee must be non-negative integer paise.'; end if;
  if btrim(coalesce(p_reason,''))='' then raise exception 'Reason is required for a fee change.'; end if;
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    select result into v_existing from public.fee_operations where school_id=p_school_id and operation='fee_change' and idempotency_key=p_idempotency_key;
    if found then return v_existing || jsonb_build_object('idempotentReplay',true); end if;
  end if;
  if p_scope='month' then
    if p_periods is null or array_length(p_periods,1) is null or array_length(p_periods,1)>60 then
      raise exception 'Month scope requires 1-60 intended periods.'; end if;
    foreach v_period in array p_periods loop
      if v_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Invalid period %.', v_period; end if;
      insert into public.student_month_fee_overrides (school_id,student_id,billing_period,monthly_fee_paise,created_by,created_by_name,reason,source,idempotency_key)
      values (p_school_id,p_student_id,v_period,p_monthly_fee_paise,p_actor_id,p_actor_name,p_reason,'admin_month_override',
        case when p_idempotency_key is null then null else p_idempotency_key||':'||v_period end)
      on conflict (school_id,idempotency_key) where idempotency_key is not null do nothing returning id into v_id;
      if v_id is not null then v_ids := v_ids || v_id; end if;
    end loop;
    v_affected := array[p_student_id]; v_from := (select min(x) from unnest(p_periods) x); v_to := (select max(x) from unnest(p_periods) x);
  else
    if p_effective_from !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'effectiveFromPeriod must be YYYY-MM.'; end if;
    if p_effective_to is not null and (p_effective_to !~ '^\d{4}-(0[1-9]|1[0-2])$' or p_effective_to<p_effective_from) then
      raise exception 'effectiveToPeriod must be YYYY-MM on/after effectiveFromPeriod.'; end if;
    v_from := p_effective_from; v_to := coalesce(p_effective_to,'9999-12');
    if p_scope='special' then
      insert into public.student_special_fee_history (school_id,student_id,monthly_fee_paise,effective_from_period,effective_to_period,created_by,created_by_name,reason,source,idempotency_key)
      values (p_school_id,p_student_id,p_monthly_fee_paise,p_effective_from,p_effective_to,p_actor_id,p_actor_name,p_reason,'admin_special_fee',p_idempotency_key)
      on conflict (school_id,idempotency_key) where idempotency_key is not null do nothing returning id into v_id;
      v_affected := array[p_student_id];
    else
      if btrim(coalesce(p_class_name,''))='' then raise exception 'Class scope requires className.'; end if;
      insert into public.class_fee_history (school_id,class_name,section,monthly_fee_paise,effective_from_period,effective_to_period,created_by,created_by_name,reason,source,idempotency_key)
      values (p_school_id,p_class_name,coalesce(p_section,''),p_monthly_fee_paise,p_effective_from,p_effective_to,p_actor_id,p_actor_name,p_reason,'admin_class_fee',p_idempotency_key)
      on conflict (school_id,idempotency_key) where idempotency_key is not null do nothing returning id into v_id;
      select coalesce(array_agg(distinct student_id),'{}') into v_affected from public.student_fee_enrollments
       where school_id=p_school_id and lower(btrim(class_name))=lower(btrim(p_class_name))
         and (btrim(coalesce(p_section,''))='' or lower(btrim(section))=lower(btrim(p_section)));
      if not (p_student_id = any(v_affected)) then v_affected := v_affected || p_student_id; end if;
    end if;
    if v_id is not null then v_ids := array[v_id]; end if;
  end if;
  -- Refresh invoice amount_due/status caches for intended months only.
  -- original_base_amount_paise and payment rows are never rewritten.
  for v_inv in select i.* from public.fee_invoices i
    where i.school_id=p_school_id and i.student_id=any(v_affected) and i.invoice_kind='monthly' and i.status<>'void'
      and i.billing_period between v_from and v_to
      and (p_scope<>'month' or i.billing_period=any(p_periods)) for update
  loop
    v_fee := public.resolve_fee_paise(p_school_id,v_inv.student_id,
      coalesce(v_inv.class_name_at_period,v_inv.class_name), coalesce(v_inv.section_at_period,''),
      v_inv.billing_period, to_char(now() at time zone 'Asia/Kolkata','YYYY-MM'), v_inv.original_base_amount_paise, null);
    if v_fee is not null then
      v_due := greatest(v_fee - v_inv.discount_paise + v_inv.late_fee_paise, 0);
      update public.fee_invoices set amount_due_paise=v_due where id=v_inv.id;
      perform public.fee_refresh_invoice_cache(v_inv.id);
    end if;
  end loop;
  v_result := jsonb_build_object('applied',true,'historyIds',to_jsonb(v_ids),'affectedStudentIds',to_jsonb(v_affected),
    'scope',p_scope,'monthlyFeePaise',p_monthly_fee_paise,'periods',to_jsonb(coalesce(p_periods,'{}'::text[])),
    'effectiveFromPeriod',p_effective_from,'effectiveToPeriod',p_effective_to);
  insert into public.billing_audit_logs (school_id,actor_id,actor_name,actor_role,action,entity_type,entity_id,reason,metadata)
  values (p_school_id,p_actor_id,p_actor_name,p_actor_role,'fee.'||p_scope||'_changed','student',p_student_id,p_reason,v_result);
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    insert into public.fee_operations (school_id,operation,idempotency_key,student_id,actor_id,result)
    values (p_school_id,'fee_change',p_idempotency_key,p_student_id,p_actor_id,v_result) on conflict do nothing;
  end if;
  return v_result;
end $$;
revoke execute on function public.apply_fee_change_v2(text,text,text,bigint,text[],text,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.apply_fee_change_v2(text,text,text,bigint,text[],text,text,text,text,text,text,text,text,text) to service_role;

-- 8. Counter payment + non-month adjustment (no fake periods) -----------------
create or replace function public.record_counter_payment_v2(
  p_school_id text, p_student_id text, p_student_name text, p_class_name text,
  p_amount_paise bigint, p_allocations jsonb, p_allow_unallocated_only boolean,
  p_payment_mode text, p_reference_utr text, p_idempotency_key text,
  p_actor_id text, p_actor_name text, p_actor_role text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sub_id text; v_result jsonb; v_existing record;
begin
  if p_idempotency_key is null or btrim(p_idempotency_key)='' then raise exception 'idempotencyKey is required.'; end if;
  select id, student_id into v_existing from public.fee_payment_submissions
   where school_id=p_school_id and student_id=p_student_id and idempotency_key=p_idempotency_key;
  if found then
    select result into v_result from public.fee_operations where school_id=p_school_id and operation='counter' and idempotency_key=p_idempotency_key;
    return coalesce(v_result, jsonb_build_object('submissionId',v_existing.id,'studentId',p_student_id)) || jsonb_build_object('idempotentReplay',true);
  end if;
  insert into public.fee_payment_submissions (school_id,student_id,student_name,class_name,idempotency_key,selected_periods,requested_allocations,submitted_amount_paise,payment_mode,reference_utr,status,submitted_by_id,submitted_by_name,source)
  values (p_school_id,p_student_id,p_student_name,p_class_name,p_idempotency_key,
    coalesce((select array_agg(coalesce(x->>'period',x->>'billingPeriod')) from jsonb_array_elements(coalesce(p_allocations,'[]'::jsonb)) x),'{}'),
    coalesce(p_allocations,'[]'::jsonb), p_amount_paise, coalesce(nullif(p_payment_mode,''),'cash'),
    coalesce(p_reference_utr,''),'pending_verification',p_actor_id,p_actor_name,'counter')
  returning id into v_sub_id;
  v_result := public.verify_payment_submission_v2(p_school_id,v_sub_id,p_amount_paise,p_allocations,p_allow_unallocated_only,p_actor_id,p_actor_name,p_actor_role,'counter:'||p_idempotency_key);
  insert into public.fee_operations (school_id,operation,idempotency_key,student_id,actor_id,result)
  values (p_school_id,'counter',p_idempotency_key,p_student_id,p_actor_id,v_result) on conflict do nothing;
  return v_result;
end $$;
revoke execute on function public.record_counter_payment_v2(text,text,text,text,bigint,jsonb,boolean,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.record_counter_payment_v2(text,text,text,text,bigint,jsonb,boolean,text,text,text,text,text,text) to service_role;

create or replace function public.record_fee_adjustment_v2(
  p_school_id text, p_student_id text, p_signed_amount_paise bigint, p_kind text, p_reason text,
  p_actor_id text, p_actor_name text, p_actor_role text, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id text; v_result jsonb; v_existing jsonb;
begin
  if p_signed_amount_paise is null or p_signed_amount_paise=0 then raise exception 'Adjustment amount must be non-zero integer paise.'; end if;
  if btrim(coalesce(p_reason,''))='' then raise exception 'Reason is required.'; end if;
  if p_kind not in ('adjustment','opening_balance') then raise exception 'Invalid adjustment kind.'; end if;
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    select result into v_existing from public.fee_operations where school_id=p_school_id and operation='adjustment' and idempotency_key=p_idempotency_key;
    if found then return v_existing || jsonb_build_object('idempotentReplay',true); end if;
  end if;
  insert into public.fee_ledger_entries (school_id,student_id,entry_type,amount_paise,direction,description,created_by,idempotency_key)
  values (p_school_id,p_student_id,p_kind,abs(p_signed_amount_paise),case when p_signed_amount_paise>0 then 'debit' else 'credit' end,p_reason,p_actor_id,p_idempotency_key)
  returning id into v_id;
  v_result := jsonb_build_object('studentId',p_student_id,'ledgerEntryId',v_id,'signedAmountPaise',p_signed_amount_paise,'kind',p_kind);
  insert into public.billing_audit_logs (school_id,actor_id,actor_name,actor_role,action,entity_type,entity_id,reason,metadata)
  values (p_school_id,p_actor_id,p_actor_name,p_actor_role,'fee.'||p_kind,'student',p_student_id,p_reason,v_result);
  if p_idempotency_key is not null and btrim(p_idempotency_key)<>'' then
    insert into public.fee_operations (school_id,operation,idempotency_key,student_id,actor_id,result)
    values (p_school_id,'adjustment',p_idempotency_key,p_student_id,p_actor_id,v_result) on conflict do nothing;
  end if;
  return v_result;
end $$;
revoke execute on function public.record_fee_adjustment_v2(text,text,bigint,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.record_fee_adjustment_v2(text,text,bigint,text,text,text,text,text,text) to service_role;

-- 9. Monthly generation: honest counts, kind/original/class-at-period --------
create or replace function public.generate_monthly_invoices(
  p_school_id text, p_period text, p_dry_run boolean default false
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_current text; v_enr record; v_fee bigint; v_created int:=0; v_would int:=0;
  v_skipped int:=0; v_unknown int:=0; v_zero int:=0; v_void int:=0; v_total bigint:=0; v_id text; v_existing record;
begin
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Invalid billing period "%".', p_period; end if;
  v_current := to_char(now() at time zone 'Asia/Kolkata','YYYY-MM');
  for v_enr in select * from public.student_fee_enrollments
    where school_id=p_school_id and is_active=true and status='active'
      and start_period<=p_period and (end_period is null or end_period>=p_period)
    order by student_id
  loop
    select id,status into v_existing from public.fee_invoices
     where school_id=p_school_id and student_id=v_enr.student_id and billing_period=p_period and invoice_kind='monthly';
    if found then
      if v_existing.status='void' then v_void:=v_void+1; else v_skipped:=v_skipped+1; end if;
      continue;
    end if;
    v_fee := public.resolve_fee_paise(p_school_id,v_enr.student_id,v_enr.class_name,v_enr.section,p_period,v_current,null,v_enr.monthly_fee_paise);
    if v_fee is null then v_unknown:=v_unknown+1; continue; end if;
    if v_fee<=0 then v_zero:=v_zero+1; continue; end if;
    v_would:=v_would+1; v_total:=v_total+v_fee;
    if not coalesce(p_dry_run,false) then
      insert into public.fee_invoices (school_id,student_id,student_name,class_name,billing_period,due_date,
        base_amount_paise,original_base_amount_paise,discount_paise,late_fee_paise,amount_due_paise,amount_paid_paise,status,invoice_kind,class_name_at_period,section_at_period)
      values (p_school_id,v_enr.student_id,coalesce(v_enr.student_name,''),coalesce(v_enr.class_name,''),p_period,
        case when p_period=v_enr.start_period and to_char(v_enr.enrollment_date,'YYYY-MM')=p_period then v_enr.enrollment_date else to_date(p_period||'-01','YYYY-MM-DD') end,
        v_fee,v_fee,0,0,v_fee,0,'unpaid','monthly',v_enr.class_name,v_enr.section)
      on conflict (school_id,student_id,billing_period) where invoice_kind='monthly' do nothing returning id into v_id;
      if v_id is not null then
        v_created:=v_created+1;
        insert into public.fee_ledger_entries (school_id,student_id,invoice_id,entry_type,amount_paise,direction,description,created_by,billing_period)
        values (p_school_id,v_enr.student_id,v_id,'invoice_charge',v_fee,'debit','Monthly tuition fee invoice for '||p_period,'system:monthly-billing',p_period);
      else v_skipped:=v_skipped+1; end if;
    end if;
  end loop;
  return jsonb_build_object('schoolId',p_school_id,'period',p_period,'dryRun',coalesce(p_dry_run,false),
    'createdCount',v_created,'wouldCreateCount',v_would,'skippedCount',v_skipped,
    'unknownFeeCount',v_unknown,'zeroFeeCount',v_zero,'voidExistingCount',v_void,'totalPaise',v_total);
end $$;
revoke execute on function public.generate_monthly_invoices(text,text,boolean) from public, anon, authenticated;
grant execute on function public.generate_monthly_invoices(text,text,boolean) to service_role;

-- 10. Reconciliation view (expanded, read-only) -------------------------------
create or replace view public.fee_reconciliation_issues as
  select s.school_id,s.student_id,null::text period,'verified_payment_without_allocation'::text code,
    'Verified submission '||s.id||' has no allocation rows (unallocated advance may be intentional)' detail,
    s.unallocated_paise::bigint amount_paise
  from public.fee_payment_submissions s where s.status in ('verified','partially_refunded','partially_reversed')
    and not exists (select 1 from public.fee_payment_allocations a where a.submission_id=s.id)
  union all
  select s.school_id,s.student_id,null::text,'unallocated_advance',
    'Submission '||s.id||' has identifiable unallocated advance; apply explicitly to a month',s.unallocated_paise::bigint
  from public.fee_payment_submissions s where s.unallocated_paise>0 and s.status in ('verified','partially_refunded','partially_reversed')
  union all
  select i.school_id,i.student_id,i.billing_period,'allocation_invoice_paid_mismatch',
    'Invoice '||i.id||' paid cache differs from signed allocations',
    (i.amount_paid_paise-coalesce(a.allocated_paise,0))::bigint
  from public.fee_invoices i left join (
    select invoice_id,sum(case when allocation_kind in ('reversal','refund') then -allocated_paise else allocated_paise end) allocated_paise
    from public.fee_payment_allocations group by invoice_id) a on a.invoice_id=i.id
  where i.status<>'void' and i.invoice_kind='monthly' and i.amount_paid_paise<>greatest(coalesce(a.allocated_paise,0),0)
  union all
  select i.school_id,i.student_id,i.billing_period,'non_month_invoice',
    'Invoice '||i.id||' kind='||i.invoice_kind||' is non-month balance',i.amount_due_paise::bigint
  from public.fee_invoices i where i.status<>'void' and i.invoice_kind<>'monthly'
  union all
  select s.school_id,min(s.student_id),null::text,'duplicate_verified_utr',
    'UTR '||upper(btrim(s.reference_utr))||' on multiple verified submissions',
    sum(coalesce(s.verified_amount_paise,s.submitted_amount_paise))::bigint
  from public.fee_payment_submissions s
  where s.status in ('verified','partially_refunded','partially_reversed') and btrim(coalesce(s.reference_utr,''))<>''
  group by s.school_id,upper(btrim(s.reference_utr)) having count(*)>1
  union all
  select e.school_id,e.student_id,to_char(m.month_start,'YYYY-MM'),'missing_invoice_month',
    'No monthly invoice for joining..current month; ledger still charges it, fee may be unknown',null::bigint
  from public.student_fee_enrollments e
  cross join lateral generate_series(to_date(e.start_period||'-01','YYYY-MM-DD'),
    least(to_date(to_char(now() at time zone 'Asia/Kolkata','YYYY-MM')||'-01','YYYY-MM-DD'),
      coalesce(to_date(e.end_period||'-01','YYYY-MM-DD'),to_date(to_char(now() at time zone 'Asia/Kolkata','YYYY-MM')||'-01','YYYY-MM-DD'))),
    interval '1 month') m(month_start)
  where e.start_period<=to_char(now() at time zone 'Asia/Kolkata','YYYY-MM')
    and not exists (select 1 from public.fee_invoices i where i.school_id=e.school_id and i.student_id=e.student_id
      and i.billing_period=to_char(m.month_start,'YYYY-MM') and i.invoice_kind='monthly')
  union all
  select i.school_id,i.student_id,i.billing_period,'void_invoice_with_allocations',
    'Void invoice '||i.id||' still has allocation rows',coalesce(a.allocated_paise,0)::bigint
  from public.fee_invoices i join (select invoice_id,sum(allocated_paise) allocated_paise from public.fee_payment_allocations group by invoice_id) a on a.invoice_id=i.id
  where i.status='void';
revoke all on public.fee_reconciliation_issues from public, anon, authenticated;
grant select on public.fee_reconciliation_issues to service_role;

-- Materialise one exact monthly invoice atomically (never fabricates base:
-- caller passes ledger-resolved fee; void/out-of-range handled by caller).
create or replace function public.materialise_monthly_invoice_v2(
  p_school_id text, p_student_id text, p_student_name text, p_class_name text, p_section text,
  p_period text, p_fee_paise bigint, p_due_date date, p_actor_id text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_inv public.fee_invoices%rowtype; v_id text;
begin
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Invalid period.'; end if;
  if p_fee_paise is null or p_fee_paise<0 then raise exception 'Fee must be non-negative integer paise.'; end if;
  select * into v_inv from public.fee_invoices where school_id=p_school_id and student_id=p_student_id
    and billing_period=p_period and invoice_kind='monthly' for update;
  if found then
    if v_inv.status='void' then raise exception 'Monthly invoice for % is void; admin must resolve before payment.', p_period; end if;
    return jsonb_build_object('invoiceId',v_inv.id,'created',false,'billingPeriod',p_period);
  end if;
  insert into public.fee_invoices (school_id,student_id,student_name,class_name,billing_period,due_date,
    base_amount_paise,original_base_amount_paise,discount_paise,late_fee_paise,amount_due_paise,amount_paid_paise,status,invoice_kind,class_name_at_period,section_at_period,notes)
  values (p_school_id,p_student_id,p_student_name,p_class_name,p_period,coalesce(p_due_date,to_date(p_period||'-01','YYYY-MM-DD')),
    p_fee_paise,p_fee_paise,0,0,p_fee_paise,0,'unpaid','monthly',p_class_name,p_section,'Materialised from month-wise fee ledger')
  on conflict (school_id,student_id,billing_period) where invoice_kind='monthly' do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.fee_invoices where school_id=p_school_id and student_id=p_student_id and billing_period=p_period and invoice_kind='monthly';
    return jsonb_build_object('invoiceId',v_id,'created',false,'billingPeriod',p_period);
  end if;
  insert into public.fee_ledger_entries (school_id,student_id,invoice_id,entry_type,amount_paise,direction,description,created_by,billing_period)
  values (p_school_id,p_student_id,v_id,'invoice_charge',p_fee_paise,'debit','Monthly tuition fee invoice for '||p_period,p_actor_id,p_period);
  return jsonb_build_object('invoiceId',v_id,'created',true,'billingPeriod',p_period);
end $$;
revoke execute on function public.materialise_monthly_invoice_v2(text,text,text,text,text,text,bigint,date,text) from public, anon, authenticated;
grant execute on function public.materialise_monthly_invoice_v2(text,text,text,text,text,text,bigint,date,text) to service_role;
