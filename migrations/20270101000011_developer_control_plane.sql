-- Generated from supabase/migrations/0011_developer_control_plane.sql for AWS Amplify Gen 3.
-- Do not edit manually; regenerate via: node scripts/generate-amplify-migrations.mjs

-- =============================================================================
-- Success Sarthi — Additive, Idempotent Migration 0011
-- Developer Control Plane:
--   1. Single Super Admin invariant (partial unique index)
--   2. developer_config_entries & developer_config_history (AES-GCM encrypted, service_role only)
--   3. developer_error_events (deduplicated telemetry, service_role only)
--   4. developer_audit_logs (append-only tamper-resistant trigger, service_role only)
--   5. Safe service_role-only DB inspection & read-only SQL RPCs
-- SAFE TO RERUN — additive, idempotent, no destructive DROP TABLE / TRUNCATE.
-- =============================================================================

create extension if not exists "pgcrypto" with schema extensions cascade;

-- ---------------------------------------------------------------------------
-- 1. Single Super Admin Invariant
--    Safely skips with NOTICE if duplicate super_admin rows currently exist.
-- ---------------------------------------------------------------------------
do $$
begin
  create unique index if not exists uq_single_super_admin
    on public.user_profiles ((true))
    where role = 'super_admin';
exception
  when unique_violation then
    raise notice 'Skipped uq_single_super_admin: multiple rows with role = ''super_admin'' already exist.';
end $$;

-- ---------------------------------------------------------------------------
-- 2. Encrypted Developer Config Store (service_role only)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_config_entries (
  id uuid primary key default gen_random_uuid(),
  config_key text not null,
  environment text not null check (environment in ('uat', 'production', 'shared')),
  category text not null default 'general',
  is_secret boolean not null default true,
  encrypted_value text,
  iv text,
  auth_tag text,
  masked_preview text not null default '',
  description text not null default '',
  requires_restart boolean not null default false,
  is_enabled boolean not null default true,
  version integer not null default 1,
  updated_by_uid text not null,
  updated_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (config_key, environment)
);

create index if not exists idx_developer_config_entries_env_cat
  on public.developer_config_entries (environment, category);

drop trigger if exists trg_developer_config_entries_updated on public.developer_config_entries;
create trigger trg_developer_config_entries_updated
  before update on public.developer_config_entries
  for each row execute function public.set_updated_at();

alter table public.developer_config_entries enable row level security;

-- ---------------------------------------------------------------------------
-- 3. Developer Config Version History (service_role only)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_config_history (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid references public.developer_config_entries(id) on delete set null,
  config_key text not null,
  environment text not null,
  version integer not null,
  action text not null check (action in ('created', 'updated', 'rotated', 'toggled', 'deleted', 'rolled_back')),
  is_secret boolean not null default true,
  prev_encrypted_value text,
  prev_iv text,
  prev_auth_tag text,
  prev_masked_preview text,
  prev_is_enabled boolean,
  actor_uid text not null,
  actor_email text,
  created_at timestamptz not null default now()
);

create index if not exists idx_developer_config_history_lookup
  on public.developer_config_history (config_key, environment, version desc);

alter table public.developer_config_history enable row level security;

-- ---------------------------------------------------------------------------
-- 4. Developer Error Events Telemetry (service_role only)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_error_events (
  id uuid primary key default gen_random_uuid(),
  correlation_id text not null,
  fingerprint text not null,
  environment text not null,
  severity text not null check (severity in ('critical', 'error', 'warning')),
  error_type text not null,
  message text not null,
  component text not null,
  route text not null default '',
  source_location text,
  stack_trace text,
  context_json jsonb not null default '{}'::jsonb,
  occurrences integer not null default 1,
  affected_requests integer not null default 1,
  status text not null default 'open' check (status in ('open', 'resolved', 'ignored')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text
);

create index if not exists idx_developer_error_events_fingerprint
  on public.developer_error_events (fingerprint, environment, status);

create index if not exists idx_developer_error_events_last_seen
  on public.developer_error_events (last_seen_at desc);

create index if not exists idx_developer_error_events_correlation
  on public.developer_error_events (correlation_id);

create index if not exists idx_developer_error_events_severity_status
  on public.developer_error_events (severity, status);

alter table public.developer_error_events enable row level security;

-- ---------------------------------------------------------------------------
-- 5. Append-Only Developer Audit Logs (tamper-resistant, service_role only)
-- ---------------------------------------------------------------------------
create table if not exists public.developer_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_uid text not null,
  actor_email text,
  action text not null,
  target_type text not null,
  target_id text not null default '',
  environment text not null,
  correlation_id text not null default '',
  outcome text not null check (outcome in ('success', 'failure', 'denied')),
  metadata_json jsonb not null default '{}'::jsonb,
  ip_address text,
  created_at timestamptz not null default now()
);

create index if not exists idx_developer_audit_logs_created
  on public.developer_audit_logs (created_at desc);

create index if not exists idx_developer_audit_logs_action_created
  on public.developer_audit_logs (action, created_at desc);

create index if not exists idx_developer_audit_logs_env_created
  on public.developer_audit_logs (environment, created_at desc);

alter table public.developer_audit_logs enable row level security;

create or replace function public.prevent_developer_audit_mutation()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'developer_audit_logs is append-only and cannot be modified or deleted';
end;
$$;

drop trigger if exists trg_prevent_developer_audit_mutation on public.developer_audit_logs;
create trigger trg_prevent_developer_audit_mutation
  before update or delete on public.developer_audit_logs
  for each row execute function public.prevent_developer_audit_mutation();

-- ---------------------------------------------------------------------------
-- 6. Safe service_role-only Database Inspection & Read-Only SQL RPCs
-- ---------------------------------------------------------------------------

-- 6a. Health snapshot
create or replace function public.dev_db_health()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_version text;
  v_size bigint;
  v_connections integer;
  v_tables integer;
begin
  select version() into v_version;
  select pg_database_size(current_database()) into v_size;
  select count(*)::integer into v_connections
    from pg_stat_activity
    where datname = current_database();
  select count(*)::integer into v_tables
    from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE';

  return jsonb_build_object(
    'version', v_version,
    'dbSizeBytes', v_size,
    'activeConnections', v_connections,
    'tableCount', v_tables,
    'serverTime', now()
  );
end;
$$;

revoke execute on function public.dev_db_health() from public, anon, authenticated;
grant execute on function public.dev_db_health() to service_role;

-- 6b. Public tables overview
create or replace function public.dev_db_tables()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  select coalesce(jsonb_agg(row_data order by table_name), '[]'::jsonb)
  into v_result
  from (
    select
      c.relname as table_name,
      jsonb_build_object(
        'tableName', c.relname,
        'estimatedRows', greatest(coalesce(s.n_live_tup, c.reltuples::bigint, 0), 0),
        'totalBytes', pg_total_relation_size(c.oid),
        'columnCount', (
          select count(*)::integer
          from information_schema.columns col
          where col.table_schema = 'public' and col.table_name = c.relname
        ),
        'rlsEnabled', c.relrowsecurity
      ) as row_data
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_stat_user_tables s on s.relid = c.oid
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
  ) t;

  return v_result;
end;
$$;

revoke execute on function public.dev_db_tables() from public, anon, authenticated;
grant execute on function public.dev_db_tables() to service_role;

-- 6c. Single table schema details
create or replace function public.dev_db_table_schema(p_table text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_clean text;
  v_oid oid;
  v_columns jsonb;
  v_pks jsonb;
  v_fks jsonb;
  v_indexes jsonb;
  v_constraints jsonb;
begin
  v_clean := btrim(coalesce(p_table, ''));
  if v_clean = '' or v_clean !~ '^[a-zA-Z_][a-zA-Z0-9_]*$' then
    raise exception 'Invalid table identifier';
  end if;

  select c.oid into v_oid
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = v_clean
    and c.relkind in ('r', 'p');

  if v_oid is null then
    raise exception 'Table % does not exist in public schema', v_clean;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'columnName', col.column_name,
      'dataType', col.data_type,
      'udtName', col.udt_name,
      'isNullable', (col.is_nullable = 'YES'),
      'columnDefault', col.column_default,
      'ordinalPosition', col.ordinal_position
    ) order by col.ordinal_position
  ), '[]'::jsonb)
  into v_columns
  from information_schema.columns col
  where col.table_schema = 'public' and col.table_name = v_clean;

  select coalesce(jsonb_agg(a.attname order by array_position(con.conkey, a.attnum)), '[]'::jsonb)
  into v_pks
  from pg_constraint con
  join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any(con.conkey)
  where con.conrelid = v_oid and con.contype = 'p';

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'constraintName', con.conname,
      'columnName', src_col.attname,
      'foreignTable', ref_tbl.relname,
      'foreignColumn', ref_col.attname,
      'definition', pg_get_constraintdef(con.oid)
    ) order by con.conname
  ), '[]'::jsonb)
  into v_fks
  from pg_constraint con
  join pg_class ref_tbl on ref_tbl.oid = con.confrelid
  join pg_attribute src_col on src_col.attrelid = con.conrelid and src_col.attnum = con.conkey[1]
  join pg_attribute ref_col on ref_col.attrelid = con.confrelid and ref_col.attnum = con.confkey[1]
  where con.conrelid = v_oid and con.contype = 'f';

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'indexName', idx.indexname,
      'indexDef', idx.indexdef
    ) order by idx.indexname
  ), '[]'::jsonb)
  into v_indexes
  from pg_indexes idx
  where idx.schemaname = 'public' and idx.tablename = v_clean;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'constraintName', con.conname,
      'constraintType', case con.contype
        when 'p' then 'PRIMARY KEY'
        when 'f' then 'FOREIGN KEY'
        when 'u' then 'UNIQUE'
        when 'c' then 'CHECK'
        when 'x' then 'EXCLUSION'
        else con.contype::text
      end,
      'definition', pg_get_constraintdef(con.oid)
    ) order by con.conname
  ), '[]'::jsonb)
  into v_constraints
  from pg_constraint con
  where con.conrelid = v_oid;

  return jsonb_build_object(
    'tableName', v_clean,
    'columns', v_columns,
    'primaryKeys', v_pks,
    'foreignKeys', v_fks,
    'indexes', v_indexes,
    'constraints', v_constraints
  );
end;
$$;

revoke execute on function public.dev_db_table_schema(text) from public, anon, authenticated;
grant execute on function public.dev_db_table_schema(text) to service_role;

-- 6d. Orphan / integrity checks (safe to_regclass guards)
create or replace function public.dev_db_orphan_check()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_checks jsonb := '[]'::jsonb;
  v_count bigint := 0;
  v_total bigint := 0;
  v_has_owner_cols boolean := false;
begin
  -- 1. student_credentials vs erp_records('students')
  if to_regclass('public.student_credentials') is not null and to_regclass('public.erp_records') is not null then
    select count(*) into v_count
    from public.student_credentials sc
    where not exists (
      select 1 from public.erp_records er
      where er.school_id = sc.school_id
        and er.collection = 'students'
        and er.id = sc.student_id
    );
    v_total := v_total + v_count;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'name', 'student_credentials_without_student_record',
      'sourceTable', 'student_credentials',
      'targetTable', 'erp_records (students)',
      'orphanCount', v_count,
      'status', case when v_count = 0 then 'ok' else 'warning' end
    ));
  else
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'name', 'student_credentials_without_student_record',
      'sourceTable', 'student_credentials',
      'targetTable', 'erp_records (students)',
      'orphanCount', 0,
      'status', 'skipped',
      'note', 'Required table not present'
    ));
  end if;

  -- 2. fee_bills vs students
  if to_regclass('public.fee_bills') is not null and to_regclass('public.students') is not null then
    select count(*) into v_count
    from public.fee_bills fb
    where not exists (
      select 1 from public.students s
      where s.school_id = fb.school_id
        and s.id = fb.student_id
    );
    v_total := v_total + v_count;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'name', 'fee_bills_without_student',
      'sourceTable', 'fee_bills',
      'targetTable', 'students',
      'orphanCount', v_count,
      'status', case when v_count = 0 then 'ok' else 'warning' end
    ));
  else
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'name', 'fee_bills_without_student',
      'sourceTable', 'fee_bills',
      'targetTable', 'students',
      'orphanCount', 0,
      'status', 'skipped',
      'note', 'Required table not present'
    ));
  end if;

  -- 3. fcm_tokens vs user_profiles / students
  if to_regclass('public.fcm_tokens') is not null and to_regclass('public.user_profiles') is not null then
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'fcm_tokens' and column_name = 'owner_type'
    ) into v_has_owner_cols;

    if v_has_owner_cols then
      select count(*) into v_count
      from public.fcm_tokens ft
      where ft.owner_type = 'staff'
        and not exists (
          select 1 from public.user_profiles up
          where up.school_id = ft.school_id and up.user_id = ft.owner_id
        );
      v_total := v_total + v_count;
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'name', 'fcm_staff_tokens_without_profile',
        'sourceTable', 'fcm_tokens (staff)',
        'targetTable', 'user_profiles',
        'orphanCount', v_count,
        'status', case when v_count = 0 then 'ok' else 'warning' end
      ));

      if to_regclass('public.student_credentials') is not null then
        select count(*) into v_count
        from public.fcm_tokens ft
        where ft.owner_type = 'student'
          and not exists (
            select 1 from public.student_credentials sc
            where sc.school_id = ft.school_id and sc.student_id = ft.owner_id
          )
          and (
            to_regclass('public.students') is null
            or not exists (
              select 1 from public.students s
              where s.school_id = ft.school_id and s.id = ft.owner_id
            )
          );
        v_total := v_total + v_count;
        v_checks := v_checks || jsonb_build_array(jsonb_build_object(
          'name', 'fcm_student_tokens_without_student',
          'sourceTable', 'fcm_tokens (student)',
          'targetTable', 'student_credentials / students',
          'orphanCount', v_count,
          'status', case when v_count = 0 then 'ok' else 'warning' end
        ));
      end if;
    else
      select count(*) into v_count
      from public.fcm_tokens ft
      where not exists (
        select 1 from public.user_profiles up
        where up.school_id = ft.school_id and up.user_id = ft.user_id
      );
      v_total := v_total + v_count;
      v_checks := v_checks || jsonb_build_array(jsonb_build_object(
        'name', 'fcm_tokens_without_profile',
        'sourceTable', 'fcm_tokens',
        'targetTable', 'user_profiles',
        'orphanCount', v_count,
        'status', case when v_count = 0 then 'ok' else 'warning' end
      ));
    end if;
  else
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'name', 'fcm_tokens_without_profile',
      'sourceTable', 'fcm_tokens',
      'targetTable', 'user_profiles',
      'orphanCount', 0,
      'status', 'skipped',
      'note', 'Required table not present'
    ));
  end if;

  -- 4. impersonation_audit_logs vs impersonation_sessions
  if to_regclass('public.impersonation_audit_logs') is not null and to_regclass('public.impersonation_sessions') is not null then
    select count(*) into v_count
    from public.impersonation_audit_logs ial
    where not exists (
      select 1 from public.impersonation_sessions s
      where s.id = ial.session_id
    );
    v_total := v_total + v_count;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'name', 'impersonation_audit_without_session',
      'sourceTable', 'impersonation_audit_logs',
      'targetTable', 'impersonation_sessions',
      'orphanCount', v_count,
      'status', case when v_count = 0 then 'ok' else 'warning' end
    ));
  else
    v_checks := v_checks || jsonb_build_array(jsonb_build_object(
      'name', 'impersonation_audit_without_session',
      'sourceTable', 'impersonation_audit_logs',
      'targetTable', 'impersonation_sessions',
      'orphanCount', 0,
      'status', 'skipped',
      'note', 'Required table not present'
    ));
  end if;

  return jsonb_build_object(
    'checkedAt', now(),
    'totalOrphans', v_total,
    'checks', v_checks
  );
end;
$$;

revoke execute on function public.dev_db_orphan_check() from public, anon, authenticated;
grant execute on function public.dev_db_orphan_check() to service_role;

-- 6e. Migration status (safe guard for supabase_migrations.schema_migrations)
create or replace function public.dev_db_migration_status()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb := '[]'::jsonb;
  v_has_name boolean := false;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return '[]'::jsonb;
  end if;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations'
      and table_name = 'schema_migrations'
      and column_name = 'name'
  ) into v_has_name;

  if v_has_name then
    execute $q$
      select coalesce(jsonb_agg(
        jsonb_build_object('version', version::text, 'name', coalesce(name::text, ''))
        order by version
      ), '[]'::jsonb)
      from supabase_migrations.schema_migrations
    $q$ into v_result;
  else
    execute $q$
      select coalesce(jsonb_agg(
        jsonb_build_object('version', version::text, 'name', '')
        order by version
      ), '[]'::jsonb)
      from supabase_migrations.schema_migrations
    $q$ into v_result;
  end if;

  return coalesce(v_result, '[]'::jsonb);
exception
  when insufficient_privilege or undefined_table or undefined_column then
    return '[]'::jsonb;
end;
$$;

revoke execute on function public.dev_db_migration_status() from public, anon, authenticated;
grant execute on function public.dev_db_migration_status() to service_role;

-- 6f. Strictly validated read-only SQL query executor (service_role only)
create or replace function public.dev_db_readonly_query(
  p_sql text,
  p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sql text;
  v_limit integer;
  v_started timestamptz;
  v_duration_ms double precision;
  v_rows jsonb := '[]'::jsonb;
  v_plan_rec record;
  v_count integer := 0;
  v_truncated boolean := false;
  v_is_explain boolean := false;
begin
  v_sql := btrim(coalesce(p_sql, ''));
  -- Strip trailing semicolons only
  v_sql := regexp_replace(v_sql, '[\s;]+$', '');
  if v_sql = '' then
    raise exception 'SQL query must not be empty';
  end if;

  -- Reject multiple statements and comment tricks
  if strpos(v_sql, ';') > 0 then
    raise exception 'Only a single SQL statement is allowed';
  end if;
  if strpos(v_sql, '--') > 0 or strpos(v_sql, '/*') > 0 then
    raise exception 'SQL comments are not allowed in read-only console queries';
  end if;

  -- Must start strictly with SELECT, WITH, or EXPLAIN
  if v_sql !~* '^(select|with|explain)\M' then
    raise exception 'Only SELECT, WITH, or EXPLAIN read-only statements are permitted';
  end if;

  -- Block mutating / administrative / filesystem / role-escalation keywords
  if v_sql ~* '\m(insert|update|delete|drop|alter|truncate|create|grant|revoke|copy|vacuum|call|do|listen|notify|prepare|execute|deallocate|lock|cluster|reindex|refresh|discard|set_config|nextval|setval|pg_terminate_backend|pg_cancel_backend|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_write_file|lo_import|lo_export|dblink)\M'
     or v_sql ~* '\mset\s+(local\s+)?(role|session)\M'
     or v_sql ~* '\mreset\s+role\M' then
    raise exception 'Query contains a disallowed keyword for read-only execution';
  end if;

  v_limit := greatest(1, least(coalesce(p_limit, 100), 500));
  v_is_explain := v_sql ~* '^explain\M';

  perform set_config('statement_timeout', '3000', true);
  v_started := clock_timestamp();

  if v_is_explain then
    for v_plan_rec in execute v_sql loop
      v_count := v_count + 1;
      if v_count > v_limit then
        v_truncated := true;
        v_count := v_limit;
        exit;
      end if;
      v_rows := v_rows || jsonb_build_array(to_jsonb(v_plan_rec));
    end loop;
    v_duration_ms := round((extract(epoch from (clock_timestamp() - v_started)) * 1000.0)::numeric, 2)::double precision;
  else
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(_t)), ''[]''::jsonb) from (%s) _t',
      format('select * from (%s) _sub limit %s', v_sql, v_limit + 1)
    ) into v_rows;
    v_duration_ms := round((extract(epoch from (clock_timestamp() - v_started)) * 1000.0)::numeric, 2)::double precision;

    if jsonb_typeof(v_rows) = 'array' then
      v_count := jsonb_array_length(v_rows);
      if v_count > v_limit then
        v_truncated := true;
        select coalesce(jsonb_agg(elem), '[]'::jsonb)
        into v_rows
        from (
          select elem
          from jsonb_array_elements(v_rows) with ordinality as x(elem, ord)
          where ord <= v_limit
          order by ord
        ) trimmed;
        v_count := v_limit;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'rows', coalesce(v_rows, '[]'::jsonb),
    'rowCount', v_count,
    'truncated', v_truncated,
    'durationMs', v_duration_ms
  );
exception
  when sqlstate '57014' then
    raise exception 'Query timed out after 3000ms limit';
end;
$$;

revoke execute on function public.dev_db_readonly_query(text, integer) from public, anon, authenticated;
grant execute on function public.dev_db_readonly_query(text, integer) to service_role;
