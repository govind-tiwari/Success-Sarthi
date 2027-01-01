-- Generated from supabase/migrations/0001_initial_schema.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Supabase PostgreSQL Schema & RLS Migration (UAT Environment)
-- Mirrors every domain model in amplify/data/resource.ts for full parity
-- between UAT (Vercel + Supabase) and Production (AWS Amplify + AWS Backend).
-- =============================================================================

-- Amplify Gen 3 compatibility helpers (in public; never modifies platform auth schema)
create extension if not exists "pgcrypto" with schema extensions cascade;

create or replace function public.current_jwt()
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
$$;

create or replace function public.current_jwt_role()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    public.current_jwt() ->> 'role',
    current_user::text
  );
$$;

-- Helper: read role from JWT app_metadata (never trust client-editable user_metadata)
create or replace function public.current_app_role()
returns text
language sql
stable
as $$
  select lower(coalesce(public.current_jwt() -> 'app_metadata' ->> 'role', 'visitor'));
$$;

-- Helper: updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Public CMS Content (Banners, Catalog, Gallery, Notices)
create table if not exists public.school_content (
  id text primary key default ('cnt_' || encode(gen_random_bytes(6), 'hex')),
  school_id text not null default 'success-sarthi',
  section text not null check (section in ('banner', 'catalog', 'gallery', 'notice')),
  title text not null,
  subtitle text default '',
  category text default '',
  media_url text default '',
  storage_key text,
  visible boolean not null default true,
  sort_order integer not null default 0,
  consent_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_school_content_lookup on public.school_content (school_id, visible, sort_order);

-- 2. School Settings
create table if not exists public.school_settings (
  school_id text primary key,
  school_name text not null,
  db_provider text not null default 'supabase',
  storage_bucket text not null default 'success-sarthi-media',
  storage_public_base_url text default '',
  cutoff_time text not null default '08:30',
  school_gstin text default '',
  updated_at timestamptz not null default now()
);

-- 3. Classes
create table if not exists public.school_classes (
  id text primary key default ('cls_' || encode(gen_random_bytes(6), 'hex')),
  school_id text not null default 'success-sarthi',
  name text not null,
  section text not null,
  capacity integer,
  class_teacher_id text,
  monthly_fee numeric(12,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_school_classes_school on public.school_classes (school_id);

-- 4. Students
create table if not exists public.students (
  id text primary key default ('stu_' || encode(gen_random_bytes(6), 'hex')),
  school_id text not null default 'success-sarthi',
  owner_uid text,
  login_id text not null unique,
  name text not null,
  class_id text not null,
  section text not null,
  roll_no text,
  card_code text unique,
  guardian_name text not null,
  guardian_phone text not null,
  photo_storage_key text,
  parental_consent boolean not null default false,
  status text not null default 'active' check (status in ('active', 'promoted', 'transferred')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_students_school_class on public.students (school_id, class_id, section);

-- 5. Admission Enquiries
create table if not exists public.admission_enquiries (
  id text primary key default ('adm_' || encode(gen_random_bytes(6), 'hex')),
  school_id text not null default 'success-sarthi',
  applicant_name text not null,
  target_class text not null,
  guardian_name text not null,
  phone text not null,
  email text default '',
  notes text default '',
  document_key text,
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'approved', 'converted', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_admissions_school_status on public.admission_enquiries (school_id, status);

-- 6. NFC / Attendance Tap Events
create table if not exists public.tap_events (
  id text primary key default ('tap_' || encode(gen_random_bytes(6), 'hex')),
  school_id text not null default 'success-sarthi',
  card_code text not null,
  reader_id text not null,
  person_id text,
  person_type text not null check (person_type in ('student', 'teacher', 'unknown')),
  event_type text not null check (event_type in ('tap_in', 'tap_out', 'duplicate_ignored', 'rejected_unknown', 'rejected_blocked', 'manual_correction')),
  tapped_at timestamptz not null default now(),
  offline_synced boolean not null default false,
  idempotency_key text not null unique
);
create index if not exists idx_tap_events_school_date on public.tap_events (school_id, tapped_at desc);

-- 7. Fee Bills (with idempotent gateway event guard)
create table if not exists public.fee_bills (
  id text primary key default ('bill_' || encode(gen_random_bytes(6), 'hex')),
  school_id text not null default 'success-sarthi',
  bill_number text not null unique,
  student_id text not null,
  student_name text not null,
  payment_mode text not null check (payment_mode in ('razorpay', 'cashfree', 'upi', 'cash', 'cheque')),
  gateway_order_id text,
  gateway_event_id text unique,
  subtotal numeric(12,2) not null default 0,
  discount numeric(12,2) not null default 0,
  late_fee numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  status text not null default 'pending' check (status in ('paid', 'pending', 'returned', 'cancelled')),
  reason text,
  receipt_storage_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_fee_bills_school_student on public.fee_bills (school_id, student_id);

-- 8. Audit Logs (append-only)
create table if not exists public.audit_logs (
  id text primary key default ('aud_' || encode(gen_random_bytes(6), 'hex')),
  school_id text not null default 'success-sarthi',
  actor_uid text,
  actor_name text not null,
  actor_role text not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  reason text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_school_created on public.audit_logs (school_id, created_at desc);

-- Updated-at triggers
create or replace trigger trg_school_content_updated before update on public.school_content for each row execute function public.set_updated_at();
create or replace trigger trg_school_settings_updated before update on public.school_settings for each row execute function public.set_updated_at();
create or replace trigger trg_school_classes_updated before update on public.school_classes for each row execute function public.set_updated_at();
create or replace trigger trg_students_updated before update on public.students for each row execute function public.set_updated_at();
create or replace trigger trg_admissions_updated before update on public.admission_enquiries for each row execute function public.set_updated_at();
create or replace trigger trg_fee_bills_updated before update on public.fee_bills for each row execute function public.set_updated_at();

-- =============================================================================
-- Row Level Security (RLS)
-- =============================================================================
alter table public.school_content enable row level security;
alter table public.school_settings enable row level security;
alter table public.school_classes enable row level security;
alter table public.students enable row level security;
alter table public.admission_enquiries enable row level security;
alter table public.tap_events enable row level security;
alter table public.fee_bills enable row level security;
alter table public.audit_logs enable row level security;

-- Public content: anyone reads visible rows; only admin writes
create policy "public_read_visible_content" on public.school_content for select using (visible = true or public.current_app_role() = 'admin');
create policy "admin_manage_content" on public.school_content for all using (public.current_app_role() = 'admin') with check (public.current_app_role() = 'admin');

-- Settings: authenticated reads; only admin writes
create policy "auth_read_settings" on public.school_settings for select using (public.current_jwt_role() = 'authenticated');
create policy "admin_manage_settings" on public.school_settings for all using (public.current_app_role() = 'admin') with check (public.current_app_role() = 'admin');

-- Classes: authenticated reads; admin & office_staff manage
create policy "auth_read_classes" on public.school_classes for select using (public.current_jwt_role() = 'authenticated');
create policy "staff_manage_classes" on public.school_classes for all using (public.current_app_role() in ('admin', 'office_staff')) with check (public.current_app_role() in ('admin', 'office_staff'));

-- Students: staff/teachers read; parents read only their own child; admin/office_staff write
create policy "read_students" on public.students for select using (
  public.current_app_role() in ('admin', 'office_staff', 'teacher') or owner_uid = (select auth.uid())
);
create policy "staff_write_students" on public.students for all using (public.current_app_role() in ('admin', 'office_staff')) with check (public.current_app_role() in ('admin', 'office_staff'));

-- Admissions: public can submit enquiry; only admin/office_staff read/update/delete
create policy "public_insert_admission" on public.admission_enquiries for insert with check (true);
create policy "staff_manage_admissions" on public.admission_enquiries for select using (public.current_app_role() in ('admin', 'office_staff'));
create policy "staff_update_admissions" on public.admission_enquiries for update using (public.current_app_role() in ('admin', 'office_staff')) with check (public.current_app_role() in ('admin', 'office_staff'));
create policy "staff_delete_admissions" on public.admission_enquiries for delete using (public.current_app_role() in ('admin', 'office_staff'));

-- Tap events: staff/teachers insert & read
create policy "staff_read_taps" on public.tap_events for select using (public.current_app_role() in ('admin', 'office_staff', 'teacher'));
create policy "staff_insert_taps" on public.tap_events for insert with check (public.current_app_role() in ('admin', 'office_staff', 'teacher'));

-- Fee bills: admin & office_staff manage
create policy "staff_manage_bills" on public.fee_bills for all using (public.current_app_role() in ('admin', 'office_staff')) with check (public.current_app_role() in ('admin', 'office_staff'));

-- Audit logs: append-only for authenticated users; readable only by admin
create policy "admin_read_audit" on public.audit_logs for select using (public.current_app_role() = 'admin');
create policy "auth_insert_audit" on public.audit_logs for insert with check (public.current_jwt_role() = 'authenticated');
