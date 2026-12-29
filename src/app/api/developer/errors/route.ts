import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { enforceDevRateLimit, getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import { redactSensitiveObject, redactSensitiveString } from '@/lib/server/devRedaction';
import { captureDeveloperError } from '@/lib/server/errorTracker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUSES = ['open', 'resolved', 'ignored'] as const;
const VALID_SEVERITIES = ['critical', 'error', 'warning'] as const;

function sanitizeFilterTerm(raw: string | null): string {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9 .@_:/-]/g, '')
    .trim()
    .slice(0, 80);
}

function parsePagination(url: URL) {
  const rawLimit = Number(url.searchParams.get('limit') ?? '25');
  const rawOffset = Number(url.searchParams.get('offset') ?? '0');
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.floor(rawLimit), 100)) : 25;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
  return { limit, offset };
}

function mapErrorRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    correlationId: String(row.correlation_id || ''),
    fingerprint: String(row.fingerprint || ''),
    environment: String(row.environment || ''),
    severity: String(row.severity || 'error'),
    errorType: String(row.error_type || 'Error'),
    message: String(row.message || ''),
    component: String(row.component || ''),
    route: String(row.route || ''),
    sourceLocation: (row.source_location as string | null) ?? null,
    stackTrace: (row.stack_trace as string | null) ?? null,
    contextJson: (row.context_json as Record<string, unknown>) ?? {},
    occurrences: Number(row.occurrences ?? 1),
    affectedRequests: Number(row.affected_requests ?? 1),
    status: String(row.status || 'open'),
    firstSeenAt: String(row.first_seen_at || ''),
    lastSeenAt: String(row.last_seen_at || ''),
    resolvedAt: (row.resolved_at as string | null) ?? null,
    resolvedBy: (row.resolved_by as string | null) ?? null,
  };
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
        action: 'developer.errors.read',
        targetType: 'error_events',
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
  const { limit, offset } = parsePagination(url);
  const statusParam = url.searchParams.get('status')?.trim().toLowerCase() || '';
  const severityParam = url.searchParams.get('severity')?.trim().toLowerCase() || '';
  const envParam = url.searchParams.get('env')?.trim().toLowerCase() || '';
  const searchParam = sanitizeFilterTerm(url.searchParams.get('search'));

  // Fetch limit + 1 rows to compute hasMore without expensive count: 'exact'
  let query = supabase
    .from('developer_error_events')
    .select('*')
    .order('last_seen_at', { ascending: false })
    .range(offset, offset + limit);

  if (statusParam && (VALID_STATUSES as readonly string[]).includes(statusParam)) {
    query = query.eq('status', statusParam);
  }
  if (severityParam && (VALID_SEVERITIES as readonly string[]).includes(severityParam)) {
    query = query.eq('severity', severityParam);
  }
  if (envParam && ['uat', 'production', 'development'].includes(envParam)) {
    query = query.eq('environment', envParam);
  }
  if (searchParam) {
    query = query.or(
      [
        `error_type.ilike.%${searchParam}%`,
        `message.ilike.%${searchParam}%`,
        `component.ilike.%${searchParam}%`,
        `route.ilike.%${searchParam}%`,
        `correlation_id.ilike.%${searchParam}%`,
      ].join(',')
    );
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

  const errors = pageRows.map((row) => mapErrorRow(row as Record<string, unknown>));
  return NextResponse.json(
    { errors, page: { limit, offset, hasMore, nextOffset } },
    { headers: { 'x-correlation-id': correlationId } }
  );
}

export async function PATCH(request: Request) {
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
        action: 'developer.errors.update',
        targetType: 'error_event',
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
    id?: string;
    status?: string;
  } | null;

  const id = typeof body?.id === 'string' ? body.id.trim() : '';
  const status = typeof body?.status === 'string' ? body.status.trim().toLowerCase() : '';

  if (!id || !(VALID_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json(
      { error: 'id and status ("open" | "resolved" | "ignored") are required.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  const updatePayload: Record<string, unknown> =
    status === 'resolved'
      ? {
          status: 'resolved',
          resolved_at: new Date().toISOString(),
          resolved_by: authCheck.user.email || authCheck.user.uid,
        }
      : {
          status,
          resolved_at: null,
          resolved_by: null,
        };

  const { data, error } = await supabase
    .from('developer_error_events')
    .update(updatePayload)
    .eq('id', id)
    .select('*')
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: redactSensitiveString(error.message) },
      { status: 500, headers: { 'x-correlation-id': correlationId } }
    );
  }
  if (!data) {
    return NextResponse.json(
      { error: 'Error event not found.' },
      { status: 404, headers: { 'x-correlation-id': correlationId } }
    );
  }

  await recordDeveloperAudit(supabase, {
    actorUid: authCheck.user.uid,
    actorEmail: authCheck.user.email,
    action: 'developer.errors.status_changed',
    targetType: 'error_event',
    targetId: id,
    environment,
    correlationId,
    outcome: 'success',
    metadata: { status },
    request,
  });

  return NextResponse.json(
    { ok: true, errorEvent: mapErrorRow(data as Record<string, unknown>) },
    { headers: { 'x-correlation-id': correlationId } }
  );
}

export async function POST(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const environment = resolveAppEnvironment();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    action?: string;
    message?: string;
    errorType?: string;
    component?: string;
    route?: string;
    stackTrace?: string;
    contextJson?: Record<string, unknown>;
    severity?: string;
  } | null;

  if (!body || typeof body !== 'object') {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  // Super-Admin-only test error generator
  if (body.action === 'test_error') {
    const authCheck = await requireDeveloperSuperAdmin(supabase, request);
    if (authCheck.errorResponse || !authCheck.user) {
      if (authCheck.errorResponse?.status === 403 || authCheck.errorResponse?.status === 428) {
        const caller = await verifyFirebaseBearerToken(request);
        void recordDeveloperAudit(supabase, {
          actorUid: caller?.uid || 'anonymous',
          actorEmail: caller?.email ?? null,
          action: 'developer.errors.test_error',
          targetType: 'error_event',
          environment,
          correlationId,
          outcome: 'denied',
          metadata: { status: authCheck.errorResponse.status },
          request,
        });
      }
      return authCheck.errorResponse!;
    }

    const rate = enforceDevRateLimit(`dev-error-ingest:${authCheck.user.uid}`, 20, 5 * 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Error ingestion rate limit exceeded.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec), 'x-correlation-id': correlationId } }
      );
    }

    const message = redactSensitiveString(
      String(body.message || 'Developer Control Plane test error verification event').trim()
    ).slice(0, 500);

    const captured = await captureDeveloperError(supabase, {
      correlationId,
      environment,
      severity: 'warning',
      errorType: 'DeveloperTestError',
      message,
      component: 'developer_control_plane',
      route: '/api/developer/errors',
      context: {
        triggeredBy: authCheck.user.email || authCheck.user.uid,
        isSyntheticTest: true,
      },
    });

    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: 'developer.errors.test_error',
      targetType: 'error_event',
      targetId: captured.id || '',
      environment,
      correlationId,
      outcome: captured.ok ? 'success' : 'failure',
      metadata: { deduplicated: Boolean(captured.deduplicated) },
      request,
    });

    if (!captured.ok) {
      return NextResponse.json(
        { error: captured.error || 'Failed to capture test error.' },
        { status: 500, headers: { 'x-correlation-id': correlationId } }
      );
    }

    return NextResponse.json(
      { ok: true, id: captured.id, deduplicated: Boolean(captured.deduplicated) },
      { headers: { 'x-correlation-id': correlationId } }
    );
  }

  // Authenticated client ErrorBoundary crash reporter
  const verified = await verifyFirebaseBearerToken(request);
  if (!verified) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401, headers: { 'x-correlation-id': correlationId } }
    );
  }

  const rate = enforceDevRateLimit(`dev-error-ingest:${verified.uid}`, 20, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Error reporting rate limit exceeded.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec), 'x-correlation-id': correlationId } }
    );
  }

  const message = redactSensitiveString(String(body.message || 'Unhandled client error').trim()).slice(0, 1_500);
  if (!message) {
    return NextResponse.json(
      { error: 'message is required.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  const errorType = redactSensitiveString(String(body.errorType || 'ClientError')).slice(0, 120);
  const component = redactSensitiveString(String(body.component || 'ErrorBoundary')).slice(0, 120);
  const route = redactSensitiveString(String(body.route || '')).slice(0, 240);
  const stackTrace = body.stackTrace ? redactSensitiveString(String(body.stackTrace)).slice(0, 4_000) : null;
  const safeContext = redactSensitiveObject(body.contextJson ?? {});
  const context: Record<string, unknown> =
    safeContext && typeof safeContext === 'object' && !Array.isArray(safeContext)
      ? { ...(safeContext as Record<string, unknown>), reporterUid: verified.uid }
      : { reporterUid: verified.uid };

  // Never allow client payloads to escalate severity to 'critical' or set status != 'open'
  const severity = body.severity === 'warning' ? 'warning' : 'error';

  const captured = await captureDeveloperError(supabase, {
    correlationId,
    environment,
    severity,
    errorType,
    message,
    component,
    route,
    stackTrace,
    context,
  });

  if (!captured.ok) {
    return NextResponse.json(
      { error: 'Failed to record error report.' },
      { status: 500, headers: { 'x-correlation-id': correlationId } }
    );
  }

  return NextResponse.json(
    { ok: true, id: captured.id, deduplicated: Boolean(captured.deduplicated) },
    { headers: { 'x-correlation-id': correlationId } }
  );
}
