import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import { maskSecret } from '@/lib/server/devCrypto';
import { redactSensitiveObject, redactSensitiveString } from '@/lib/server/devRedaction';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface TableSpec {
  pkColumns: string[];
  orderBy: string;
  searchColumns: string[];
  allowWrite: boolean;
  maskedColumns?: string[];
  hiddenColumns?: string[];
}

const TABLE_ALLOWLIST: Record<string, TableSpec> = {
  school_settings: {
    pkColumns: ['school_id'],
    orderBy: 'updated_at',
    searchColumns: ['school_id', 'school_name', 'db_provider'],
    allowWrite: true,
  },
  school_content: {
    pkColumns: ['id'],
    orderBy: 'sort_order',
    searchColumns: ['id', 'school_id', 'section', 'title', 'category'],
    allowWrite: true,
  },
  school_classes: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'name', 'section'],
    allowWrite: true,
  },
  students: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'login_id', 'name', 'class_id', 'section', 'card_code'],
    allowWrite: true,
  },
  admission_enquiries: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'applicant_name', 'target_class', 'phone', 'status'],
    allowWrite: true,
  },
  tap_events: {
    pkColumns: ['id'],
    orderBy: 'tapped_at',
    searchColumns: ['id', 'school_id', 'card_code', 'reader_id', 'person_id', 'event_type'],
    allowWrite: false,
  },
  fee_bills: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'bill_number', 'student_id', 'student_name', 'payment_mode'],
    allowWrite: true,
  },
  erp_records: {
    pkColumns: ['school_id', 'collection', 'id'],
    orderBy: 'updated_at',
    searchColumns: ['school_id', 'collection', 'id'],
    allowWrite: true,
  },
  user_profiles: {
    pkColumns: ['school_id', 'user_id'],
    orderBy: 'last_login_at',
    searchColumns: ['school_id', 'user_id', 'email', 'display_name', 'role'],
    allowWrite: true,
  },
  user_auth_identities: {
    pkColumns: ['id'],
    orderBy: 'last_used_at',
    searchColumns: ['id', 'school_id', 'user_id', 'provider', 'email'],
    allowWrite: false,
  },
  user_activity_logs: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'actor_uid', 'actor_email', 'event_type', 'action'],
    allowWrite: false,
  },
  notification_outbox: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'channel', 'event_type', 'recipient', 'status'],
    allowWrite: true,
  },
  in_app_notifications: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'event_type', 'category', 'title'],
    allowWrite: true,
  },
  fcm_tokens: {
    pkColumns: ['id'],
    orderBy: 'last_seen_at',
    searchColumns: ['id', 'school_id', 'user_id', 'platform'],
    allowWrite: true,
    maskedColumns: ['token'],
  },
  student_credentials: {
    pkColumns: ['school_id', 'student_id'],
    orderBy: 'updated_at',
    searchColumns: ['school_id', 'student_id', 'login_id'],
    allowWrite: false,
    hiddenColumns: ['password_hash'],
  },
  impersonation_sessions: {
    pkColumns: ['id'],
    orderBy: 'started_at',
    searchColumns: ['id', 'super_admin_email', 'target_user_id', 'target_user_role', 'status'],
    allowWrite: false,
  },
  audit_logs: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'actor_name', 'action', 'entity_type', 'entity_id'],
    allowWrite: false,
  },
  account_audit_logs: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'school_id', 'actor_email', 'target_email', 'action'],
    allowWrite: false,
  },
  impersonation_audit_logs: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'session_id', 'super_admin_email', 'target_user_id', 'action'],
    allowWrite: false,
  },
  developer_error_events: {
    pkColumns: ['id'],
    orderBy: 'last_seen_at',
    searchColumns: ['id', 'correlation_id', 'environment', 'severity', 'error_type', 'component', 'status'],
    allowWrite: false,
  },
  developer_config_entries: {
    pkColumns: ['id'],
    orderBy: 'updated_at',
    searchColumns: ['id', 'config_key', 'environment', 'category'],
    allowWrite: false,
    hiddenColumns: ['encrypted_value', 'iv', 'auth_tag'],
  },
  developer_config_history: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'config_key', 'environment', 'action', 'actor_email'],
    allowWrite: false,
    hiddenColumns: ['prev_encrypted_value', 'prev_iv', 'prev_auth_tag'],
  },
  developer_audit_logs: {
    pkColumns: ['id'],
    orderBy: 'created_at',
    searchColumns: ['id', 'actor_email', 'action', 'target_type', 'environment', 'outcome'],
    allowWrite: false,
  },
};

const STRICTLY_PROTECTED_MUTATION_TABLES = new Set([
  'developer_audit_logs',
  'developer_config_entries',
  'developer_config_history',
  'account_audit_logs',
  'impersonation_audit_logs',
  'audit_logs',
  'student_credentials',
]);

const GLOBAL_SENSITIVE_COLUMNS = new Set([
  'password_hash',
  'encrypted_value',
  'iv',
  'auth_tag',
  'prev_encrypted_value',
  'prev_iv',
  'prev_auth_tag',
]);

function sanitizeTableRow(row: Record<string, unknown>, spec: TableSpec): Record<string, unknown> {
  const hidden = new Set(spec.hiddenColumns ?? []);
  const masked = new Set(spec.maskedColumns ?? []);
  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(row)) {
    if (hidden.has(key) || GLOBAL_SENSITIVE_COLUMNS.has(key)) {
      out[key] = '[REDACTED]';
    } else if (masked.has(key) && typeof value === 'string') {
      out[key] = maskSecret(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

function sanitizeSearchTerm(raw: string | null): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9 .@_:/-]/g, '')
    .trim()
    .slice(0, 80);
}

function isValidTableName(raw: string | null | undefined): raw is string {
  return Boolean(raw && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(raw) && Object.prototype.hasOwnProperty.call(TABLE_ALLOWLIST, raw));
}

function resolvePrimaryKeyFilter(
  spec: TableSpec,
  rawPk: unknown,
  rawId: unknown,
  fallbackRecord?: Record<string, unknown>
): { filter: Record<string, string>; error?: string } {
  const pkObj =
    rawPk && typeof rawPk === 'object' && !Array.isArray(rawPk)
      ? (rawPk as Record<string, unknown>)
      : rawId && typeof rawId === 'object' && !Array.isArray(rawId)
        ? (rawId as Record<string, unknown>)
        : null;

  if (spec.pkColumns.length === 1) {
    const pk = spec.pkColumns[0];
    const fromPkObj =
      pkObj && pkObj[pk] !== undefined && pkObj[pk] !== null ? String(pkObj[pk]).trim() : '';
    const fromRawId =
      typeof rawId === 'string' && rawId.trim()
        ? rawId.trim()
        : typeof rawId === 'number' && Number.isFinite(rawId)
          ? String(rawId)
          : '';
    const fromFallback =
      fallbackRecord && fallbackRecord[pk] !== undefined && fallbackRecord[pk] !== null
        ? String(fallbackRecord[pk]).trim()
        : '';
    const idVal = fromPkObj || fromRawId || fromFallback;
    if (!idVal) return { filter: {}, error: `Primary key "${pk}" is required.` };
    return { filter: { [pk]: idVal } };
  }

  // Composite primary key
  const filter: Record<string, string> = {};
  for (const col of spec.pkColumns) {
    const fromPkObj =
      pkObj && pkObj[col] !== undefined && pkObj[col] !== null ? String(pkObj[col]).trim() : '';
    const fromRawId =
      col === spec.pkColumns[spec.pkColumns.length - 1] && typeof rawId === 'string'
        ? rawId.trim()
        : '';
    const fromFallback =
      fallbackRecord && fallbackRecord[col] !== undefined && fallbackRecord[col] !== null
        ? String(fallbackRecord[col]).trim()
        : '';
    const val = fromPkObj || fromRawId || fromFallback;
    if (!val) {
      return {
        filter: {},
        error: `Composite primary key requires all columns: ${spec.pkColumns.join(', ')}.`,
      };
    }
    filter[col] = val;
  }
  return { filter };
}

export async function GET(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const environment = resolveAppEnvironment();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireDeveloperSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) {
    if (authCheck.errorResponse?.status === 403 || authCheck.errorResponse?.status === 428) {
      const caller = await verifyFirebaseBearerToken(request);
      void recordDeveloperAudit(supabase, {
        actorUid: caller?.uid || 'anonymous',
        actorEmail: caller?.email ?? null,
        action: 'developer.database.read',
        targetType: 'database',
        environment,
        correlationId,
        outcome: 'denied',
        metadata: { status: authCheck.errorResponse.status },
        request,
      });
    }
    return authCheck.errorResponse!;
  }

  const url = new URL(request.url);
  const action = String(url.searchParams.get('action') || 'health').trim().toLowerCase();
  const table = url.searchParams.get('table')?.trim() || '';
  const search = sanitizeSearchTerm(url.searchParams.get('search'));
  const rawLimit = Number(url.searchParams.get('limit') ?? '25');
  const rawOffset = Number(url.searchParams.get('offset') ?? '0');
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

  try {
    switch (action) {
      case 'health': {
        const { data, error } = await supabase.rpc('dev_db_health');
        if (error) {
          return NextResponse.json(
            { error: redactSensitiveString(error.message) },
            { status: 500, headers: { 'x-correlation-id': correlationId } }
          );
        }
        return NextResponse.json(data ?? {}, { headers: { 'x-correlation-id': correlationId } });
      }

      case 'tables': {
        const { data, error } = await supabase.rpc('dev_db_tables');
        if (error) {
          return NextResponse.json(
            { error: redactSensitiveString(error.message) },
            { status: 500, headers: { 'x-correlation-id': correlationId } }
          );
        }
        return NextResponse.json(
          { tables: Array.isArray(data) ? data : [] },
          { headers: { 'x-correlation-id': correlationId } }
        );
      }

      case 'schema': {
        if (!isValidTableName(table)) {
          return NextResponse.json(
            { error: 'Invalid or non-allowlisted table name.' },
            { status: 400, headers: { 'x-correlation-id': correlationId } }
          );
        }
        const { data, error } = await supabase.rpc('dev_db_table_schema', { p_table: table });
        if (error) {
          return NextResponse.json(
            { error: redactSensitiveString(error.message) },
            { status: 500, headers: { 'x-correlation-id': correlationId } }
          );
        }
        const schema = (data ?? {}) as Record<string, unknown>;
        return NextResponse.json(
          {
            table: String(schema.tableName || table),
            tableName: String(schema.tableName || table),
            columns: schema.columns ?? [],
            primaryKeys: schema.primaryKeys ?? [],
            foreignKeys: schema.foreignKeys ?? [],
            indexes: schema.indexes ?? [],
            constraints: schema.constraints ?? [],
          },
          { headers: { 'x-correlation-id': correlationId } }
        );
      }

      case 'records': {
        if (!isValidTableName(table)) {
          return NextResponse.json(
            { error: 'Invalid or non-allowlisted table name.' },
            { status: 400, headers: { 'x-correlation-id': correlationId } }
          );
        }
        const spec = TABLE_ALLOWLIST[table];
        const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.floor(rawLimit), 100)) : 25;

        // Fetch limit + 1 rows to compute hasMore without expensive count: 'exact'
        let query = supabase
          .from(table)
          .select('*')
          .order(spec.orderBy, { ascending: false })
          .range(offset, offset + limit);

        if (search && spec.searchColumns.length > 0) {
          const orExpr = spec.searchColumns.map((col) => `${col}.ilike.%${search}%`).join(',');
          query = query.or(orExpr);
        }

        const { data, error } = await query;
        if (error) {
          return NextResponse.json(
            { error: redactSensitiveString(error.message) },
            { status: 500, headers: { 'x-correlation-id': correlationId } }
          );
        }

        const rawRows = data ?? [];
        const hasMore = rawRows.length > limit;
        const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;
        const nextOffset = hasMore ? offset + limit : null;
        const rows = pageRows.map((row) => sanitizeTableRow(row as Record<string, unknown>, spec));

        return NextResponse.json(
          {
            table,
            primaryKey: spec.pkColumns,
            primaryKeys: spec.pkColumns,
            allowWrite: spec.allowWrite && !STRICTLY_PROTECTED_MUTATION_TABLES.has(table),
            rows,
            page: { limit, offset, hasMore, nextOffset },
          },
          { headers: { 'x-correlation-id': correlationId } }
        );
      }

      case 'orphans': {
        const { data, error } = await supabase.rpc('dev_db_orphan_check');
        if (error) {
          return NextResponse.json(
            { error: redactSensitiveString(error.message) },
            { status: 500, headers: { 'x-correlation-id': correlationId } }
          );
        }
        const payload = (data ?? {}) as { checkedAt?: string; totalOrphans?: number; checks?: unknown[] };
        return NextResponse.json(
          {
            checkedAt: payload.checkedAt ?? new Date().toISOString(),
            totalOrphans: Number(payload.totalOrphans ?? 0),
            checks: Array.isArray(payload.checks) ? payload.checks : [],
          },
          { headers: { 'x-correlation-id': correlationId } }
        );
      }

      case 'migrations': {
        const { data, error } = await supabase.rpc('dev_db_migration_status');
        if (error) {
          return NextResponse.json(
            { error: redactSensitiveString(error.message) },
            { status: 500, headers: { 'x-correlation-id': correlationId } }
          );
        }
        return NextResponse.json(
          { migrations: Array.isArray(data) ? data : [] },
          { headers: { 'x-correlation-id': correlationId } }
        );
      }

      case 'backup': {
        if (!isValidTableName(table)) {
          return NextResponse.json(
            { error: 'Invalid or non-allowlisted table name for backup export.' },
            { status: 400, headers: { 'x-correlation-id': correlationId } }
          );
        }
        const spec = TABLE_ALLOWLIST[table];
        const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.floor(rawLimit), 1_000)) : 1_000;

        const { data, error } = await supabase
          .from(table)
          .select('*')
          .order(spec.orderBy, { ascending: false })
          .limit(limit);

        if (error) {
          return NextResponse.json(
            { error: redactSensitiveString(error.message) },
            { status: 500, headers: { 'x-correlation-id': correlationId } }
          );
        }

        const sanitizedRows = (data ?? []).map((row) =>
          redactSensitiveObject(sanitizeTableRow(row as Record<string, unknown>, spec))
        );
        const exportedAt = new Date().toISOString();
        const filename = `${table}-backup-${exportedAt.slice(0, 10)}.json`;

        await recordDeveloperAudit(supabase, {
          actorUid: authCheck.user.uid,
          actorEmail: authCheck.user.email,
          action: 'developer.database.backup',
          targetType: 'table',
          targetId: table,
          environment,
          correlationId,
          outcome: 'success',
          metadata: { rowCount: sanitizedRows.length, limit },
          request,
        });

        const payload = JSON.stringify(
          {
            table,
            environment,
            exportedAt,
            exportedBy: authCheck.user.email || authCheck.user.uid,
            rowCount: sanitizedRows.length,
            redacted: true,
            rows: sanitizedRows,
          },
          null,
          2
        );

        return new NextResponse(payload, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Cache-Control': 'no-store',
            'x-correlation-id': correlationId,
          },
        });
      }

      default:
        return NextResponse.json(
          { error: 'Unsupported action. Use health, tables, schema, records, orphans, migrations, or backup.' },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
    }
  } catch (err) {
    return NextResponse.json(
      { error: redactSensitiveString(err instanceof Error ? err.message : 'Database request failed') },
      { status: 500, headers: { 'x-correlation-id': correlationId } }
    );
  }
}

export async function POST(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const environment = resolveAppEnvironment();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireDeveloperSuperAdmin(supabase, request, { requireStepUp: true });
  if (authCheck.errorResponse || !authCheck.user) {
    if (authCheck.errorResponse?.status === 403 || authCheck.errorResponse?.status === 428) {
      const caller = await verifyFirebaseBearerToken(request);
      void recordDeveloperAudit(supabase, {
        actorUid: caller?.uid || 'anonymous',
        actorEmail: caller?.email ?? null,
        action: 'developer.database.mutate',
        targetType: 'database',
        environment,
        correlationId,
        outcome: 'denied',
        metadata: { status: authCheck.errorResponse.status },
        request,
      });
    }
    return authCheck.errorResponse!;
  }

  const body = (await request.json().catch(() => null)) as {
    action?: string;
    table?: string;
    id?: unknown;
    pk?: Record<string, unknown>;
    record?: Record<string, unknown>;
  } | null;

  const action = body?.action === 'insert' || body?.action === 'update' || body?.action === 'delete'
    ? body.action
    : null;
  const table = String(body?.table || '').trim();

  if (!action || !isValidTableName(table)) {
    return NextResponse.json(
      { error: 'Valid action ("insert" | "update" | "delete") and allowlisted table are required.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  const spec = TABLE_ALLOWLIST[table];
  if (STRICTLY_PROTECTED_MUTATION_TABLES.has(table) || !spec.allowWrite) {
    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: `developer.database.${action}`,
      targetType: 'table',
      targetId: table,
      environment,
      correlationId,
      outcome: 'denied',
      metadata: { reason: 'protected_table' },
      request,
    });
    return NextResponse.json(
      { error: `Direct mutations to "${table}" are strictly prohibited.` },
      { status: 403, headers: { 'x-correlation-id': correlationId } }
    );
  }

  const record = body?.record && typeof body.record === 'object' && !Array.isArray(body.record)
    ? body.record
    : null;

  // Enforce Single Super Admin invariant on user_profiles writes
  if (table === 'user_profiles') {
    const requestedRole = typeof record?.role === 'string' ? record.role.trim().toLowerCase() : '';
    if (requestedRole === 'super_admin') {
      await recordDeveloperAudit(supabase, {
        actorUid: authCheck.user.uid,
        actorEmail: authCheck.user.email,
        action: `developer.database.${action}`,
        targetType: 'table',
        targetId: table,
        environment,
        correlationId,
        outcome: 'denied',
        metadata: { reason: 'single_super_admin_invariant' },
        request,
      });
      return NextResponse.json(
        { error: 'Inserting or promoting a super_admin role via database CRUD is strictly forbidden.' },
        { status: 403, headers: { 'x-correlation-id': correlationId } }
      );
    }
  }

  try {
    if (action === 'insert') {
      if (!record || Object.keys(record).length === 0) {
        return NextResponse.json(
          { error: 'record object is required for insert.' },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
      }

      const { data, error } = await supabase.from(table).insert(record).select('*').single();
      if (error) {
        await recordDeveloperAudit(supabase, {
          actorUid: authCheck.user.uid,
          actorEmail: authCheck.user.email,
          action: 'developer.database.insert',
          targetType: 'table',
          targetId: table,
          environment,
          correlationId,
          outcome: 'failure',
          metadata: { error: redactSensitiveString(error.message) },
          request,
        });
        return NextResponse.json(
          { error: redactSensitiveString(error.message) },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
      }

      const sanitized = sanitizeTableRow(data as Record<string, unknown>, spec);
      await recordDeveloperAudit(supabase, {
        actorUid: authCheck.user.uid,
        actorEmail: authCheck.user.email,
        action: 'developer.database.insert',
        targetType: 'table',
        targetId: table,
        environment,
        correlationId,
        outcome: 'success',
        metadata: {
          keys: Object.keys(record),
          stepUpMethod: authCheck.stepUpMethod,
        },
        request,
      });

      return NextResponse.json({ ok: true, row: sanitized }, { headers: { 'x-correlation-id': correlationId } });
    }

    // update / delete require valid PK filter (supports composite pk object or legacy id)
    const { filter, error: pkError } = resolvePrimaryKeyFilter(
      spec,
      body?.pk,
      body?.id,
      record ?? undefined
    );
    if (pkError) {
      return NextResponse.json({ error: pkError }, { status: 400, headers: { 'x-correlation-id': correlationId } });
    }

    // Prevent deleting or demoting the single super_admin profile via raw CRUD
    if (table === 'user_profiles') {
      let checkQuery = supabase.from('user_profiles').select('role');
      for (const [col, val] of Object.entries(filter)) {
        checkQuery = checkQuery.eq(col, val);
      }
      const { data: existingProfile } = await checkQuery.maybeSingle();
      if (existingProfile?.role === 'super_admin') {
        await recordDeveloperAudit(supabase, {
          actorUid: authCheck.user.uid,
          actorEmail: authCheck.user.email,
          action: `developer.database.${action}`,
          targetType: 'table',
          targetId: table,
          environment,
          correlationId,
          outcome: 'denied',
          metadata: { reason: 'cannot_modify_super_admin_row' },
          request,
        });
        return NextResponse.json(
          { error: 'Modifying or deleting the protected super_admin profile is forbidden.' },
          { status: 403, headers: { 'x-correlation-id': correlationId } }
        );
      }
    }

    if (action === 'update') {
      if (!record || Object.keys(record).length === 0) {
        return NextResponse.json(
          { error: 'record object is required for update.' },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
      }

      const updatePayload: Record<string, unknown> = { ...record };
      for (const pkCol of spec.pkColumns) {
        delete updatePayload[pkCol];
      }
      if (Object.keys(updatePayload).length === 0) {
        return NextResponse.json(
          { error: 'No updatable fields provided.' },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
      }

      let query = supabase.from(table).update(updatePayload);
      for (const [col, val] of Object.entries(filter)) {
        query = query.eq(col, val);
      }
      const { data, error } = await query.select('*').maybeSingle();
      if (error) {
        await recordDeveloperAudit(supabase, {
          actorUid: authCheck.user.uid,
          actorEmail: authCheck.user.email,
          action: 'developer.database.update',
          targetType: 'table',
          targetId: table,
          environment,
          correlationId,
          outcome: 'failure',
          metadata: { pk: filter, error: redactSensitiveString(error.message) },
          request,
        });
        return NextResponse.json(
          { error: redactSensitiveString(error.message) },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
      }
      if (!data) {
        return NextResponse.json(
          { error: 'Record not found.' },
          { status: 404, headers: { 'x-correlation-id': correlationId } }
        );
      }

      const sanitized = sanitizeTableRow(data as Record<string, unknown>, spec);
      await recordDeveloperAudit(supabase, {
        actorUid: authCheck.user.uid,
        actorEmail: authCheck.user.email,
        action: 'developer.database.update',
        targetType: 'table',
        targetId: table,
        environment,
        correlationId,
        outcome: 'success',
        metadata: { pk: filter, fields: Object.keys(updatePayload), stepUpMethod: authCheck.stepUpMethod },
        request,
      });

      return NextResponse.json({ ok: true, row: sanitized }, { headers: { 'x-correlation-id': correlationId } });
    }

    // delete
    let delQuery = supabase.from(table).delete();
    for (const [col, val] of Object.entries(filter)) {
      delQuery = delQuery.eq(col, val);
    }
    const { data, error } = await delQuery.select('*').maybeSingle();
    if (error) {
      await recordDeveloperAudit(supabase, {
        actorUid: authCheck.user.uid,
        actorEmail: authCheck.user.email,
        action: 'developer.database.delete',
        targetType: 'table',
        targetId: table,
        environment,
        correlationId,
        outcome: 'failure',
        metadata: { pk: filter, error: redactSensitiveString(error.message) },
        request,
      });
      return NextResponse.json(
        { error: redactSensitiveString(error.message) },
        { status: 400, headers: { 'x-correlation-id': correlationId } }
      );
    }
    if (!data) {
      return NextResponse.json(
        { error: 'Record not found.' },
        { status: 404, headers: { 'x-correlation-id': correlationId } }
      );
    }

    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: 'developer.database.delete',
      targetType: 'table',
      targetId: table,
      environment,
      correlationId,
      outcome: 'success',
      metadata: { pk: filter, stepUpMethod: authCheck.stepUpMethod },
      request,
    });

    return NextResponse.json({ ok: true, deleted: true, pk: filter }, { headers: { 'x-correlation-id': correlationId } });
  } catch (err) {
    return NextResponse.json(
      { error: redactSensitiveString(err instanceof Error ? err.message : 'Database mutation failed') },
      { status: 500, headers: { 'x-correlation-id': correlationId } }
    );
  }
}
