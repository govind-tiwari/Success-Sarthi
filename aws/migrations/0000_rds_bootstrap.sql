-- =============================================================================
-- Success Sarthi — Portable PostgreSQL Bootstrap (AWS Amplify / Amazon RDS)
-- Run THIS file ONCE BEFORE applying supabase/migrations/0001..0013 on a
-- fresh AWS Amplify Basic PostgreSQL or Amazon RDS PostgreSQL database.
--
-- Purpose:
--   Provides minimal compatibility objects for legacy Supabase SQL syntax
--   referenced by historical migrations (0001..0011):
--     - pgcrypto extension
--     - service_role / anon / authenticated roles (if not already present)
--     - auth.users minimal table stub (only for historical FK in 0001)
--     - auth.uid(), auth.role(), auth.jwt() helper stubs
--
-- Security note:
--   All live API routes authenticate users server-side via Firebase ID tokens
--   (src/lib/server/auth.ts) or HMAC student sessions (studentAuth.ts) and
--   enforce RBAC strictly in TypeScript before querying PostgreSQL.
-- =============================================================================

create extension if not exists pgcrypto;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end
$$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.current_user_id', true), '')::uuid;
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(nullif(current_setting('app.current_role', true), ''), 'service_role');
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(nullif(current_setting('app.current_jwt', true), '')::jsonb, '{}'::jsonb);
$$;

-- Grant execution & table usage to service_role (backend server connects as DB user granted service_role)
grant usage on schema public, auth to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public, auth to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
