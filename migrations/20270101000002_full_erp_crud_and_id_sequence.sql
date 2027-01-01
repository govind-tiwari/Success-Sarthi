-- Generated from supabase/migrations/0002_full_erp_crud_and_id_sequence.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive Migration 0002
-- Adds Admin-configurable Student ID sequence columns + remaining ERP tables
-- for complete A-to-Z CRUD persistence in Supabase PostgreSQL (UAT).
-- =============================================================================

alter table public.school_settings
  add column if not exists student_id_prefix text not null default 'SS-2026-',
  add column if not exists student_id_next_seq integer not null default 105,
  add column if not exists student_id_padding integer not null default 3,
  add column if not exists student_id_suffix text not null default '';

alter table public.school_classes
  add column if not exists teacher_name text default '',
  add column if not exists co_teachers jsonb not null default '[]'::jsonb;

alter table public.students
  add column if not exists fee_due numeric(12,2) not null default 0,
  add column if not exists attendance_pct numeric(5,2) not null default 100,
  add column if not exists last_remarks text default '',
  add column if not exists achievements jsonb not null default '[]'::jsonb,
  add column if not exists marks jsonb not null default '[]'::jsonb;

-- Unified JSON payload table for complete ERP collection sync across UAT/dev
-- (keeps normalized SQL tables intact while guaranteeing zero dropped fields)
create table if not exists public.erp_records (
  school_id text not null default 'success-sarthi',
  collection text not null check (collection in (
    'settings', 'content', 'classes', 'students', 'staff',
    'admissions', 'readers', 'attendance', 'inventory',
    'bills', 'notices', 'academics', 'holidays', 'audit_logs'
  )),
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (school_id, collection, id)
);

create index if not exists idx_erp_records_lookup on public.erp_records (school_id, collection);

create or replace trigger trg_erp_records_updated
  before update on public.erp_records
  for each row execute function public.set_updated_at();

alter table public.erp_records enable row level security;

create policy "public_read_erp_content" on public.erp_records
  for select using (
    collection = 'content' or public.current_app_role() in ('admin', 'office_staff', 'teacher')
  );

create policy "staff_write_erp_records" on public.erp_records
  for all using (public.current_app_role() in ('admin', 'office_staff', 'teacher'))
  with check (public.current_app_role() in ('admin', 'office_staff', 'teacher'));

create policy "public_insert_admission_record" on public.erp_records
  for insert with check (collection = 'admissions');

-- Atomic Student ID sequence allocator function
create or replace function public.next_student_id(p_school_id text)
returns text
language plpgsql
security definer
as $$
declare
  v_prefix text;
  v_seq integer;
  v_pad integer;
  v_suffix text;
  v_formatted text;
begin
  update public.school_settings
    set student_id_next_seq = student_id_next_seq + 1
    where school_id = p_school_id
    returning student_id_prefix, student_id_next_seq - 1, student_id_padding, student_id_suffix
    into v_prefix, v_seq, v_pad, v_suffix;

  if not found then
    insert into public.school_settings (school_id, school_name, student_id_prefix, student_id_next_seq, student_id_padding, student_id_suffix)
    values (p_school_id, 'Success Sarthi', 'SS-2026-', 2, 3, '')
    returning student_id_prefix, 1, student_id_padding, student_id_suffix
    into v_prefix, v_seq, v_pad, v_suffix;
  end if;

  v_formatted := case
    when v_pad > 0 then lpad(v_seq::text, v_pad, '0')
    else v_seq::text
  end;
  return coalesce(v_prefix, '') || v_formatted || coalesce(v_suffix, '');
end;
$$;
