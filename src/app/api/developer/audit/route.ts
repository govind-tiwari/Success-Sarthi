import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import { redactSensitiveString } from '@/lib/server/devRedaction';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_OUTCOMES = ['success', 'failure', 'denied'] as const;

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
        action: 'developer.audit.read',
        targetType: 'audit_logs',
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
  const envParam = url.searchParams.get('env')?.trim().toLowerCase() || '';
  const outcomeParam = url.searchParams.get('outcome')?.trim().toLowerCase() || '';
  const actionParam = url.searchParams.get('action')?.replace(/[^a-zA-Z0-9._-]/g, '').trim().slice(0, 80) || '';
  const searchParam = sanitizeFilterTerm(url.searchParams.get('search'));

  // Fetch limit + 1 rows to compute hasMore without expensive count: 'exact'
  let query = supabase
    .from('developer_audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit);

  if (envParam && ['uat', 'production', 'shared', 'development'].includes(envParam)) {
    query = query.eq('environment', envParam);
  }
  if (outcomeParam && (VALID_OUTCOMES as readonly string[]).includes(outcomeParam)) {
    query = query.eq('outcome', outcomeParam);
  }
  if (actionParam) {
    query = query.ilike('action', `%${actionParam}%`);
  }
  if (searchParam) {
    query = query.or(
      [
        `action.ilike.%${searchParam}%`,
        `actor_email.ilike.%${searchParam}%`,
        `target_type.ilike.%${searchParam}%`,
        `target_id.ilike.%${searchParam}%`,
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

  const logs = pageRows.map((row) => ({
    id: String(row.id),
    actorUid: String(row.actor_uid || ''),
    actorEmail: (row.actor_email as string | null) ?? null,
    action: String(row.action || ''),
    targetType: String(row.target_type || ''),
    targetId: String(row.target_id || ''),
    environment: String(row.environment || ''),
    correlationId: String(row.correlation_id || ''),
    outcome: String(row.outcome || ''),
    metadataJson: (row.metadata_json as Record<string, unknown>) ?? {},
    ipAddress: (row.ip_address as string | null) ?? null,
    createdAt: String(row.created_at || ''),
  }));

  return NextResponse.json(
    { logs, page: { limit, offset, hasMore, nextOffset } },
    { headers: { 'x-correlation-id': correlationId } }
  );
}
