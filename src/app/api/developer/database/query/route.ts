import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { enforceDevRateLimit, getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import { redactSensitiveObject, redactSensitiveString } from '@/lib/server/devRedaction';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
        action: 'developer.database.query',
        targetType: 'sql_console',
        environment,
        correlationId,
        outcome: 'denied',
        metadata: { status: authCheck.errorResponse.status },
        request,
      });
    }
    return authCheck.errorResponse!;
  }

  const user = authCheck.user;
  const rate = enforceDevRateLimit(`dev-db-query:${user.uid}`, 30, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'SQL diagnostics rate limit exceeded. Please wait before running more queries.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec), 'x-correlation-id': correlationId } }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    sql?: string;
    limit?: number;
  } | null;

  const sql = typeof body?.sql === 'string' ? body.sql.trim() : '';
  if (!sql) {
    return NextResponse.json(
      { error: 'sql query string is required.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  const rawLimit = Number(body?.limit ?? 50);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.floor(rawLimit), 500)) : 50;

  try {
    const { data, error } = await supabase.rpc('dev_db_readonly_query', {
      p_sql: sql,
      p_limit: limit,
    });

    if (error) {
      const message = redactSensitiveString(error.message);
      await recordDeveloperAudit(supabase, {
        actorUid: user.uid,
        actorEmail: user.email,
        action: 'developer.database.query',
        targetType: 'sql_console',
        environment,
        correlationId,
        outcome: 'failure',
        metadata: {
          sqlPreview: redactSensitiveString(sql.slice(0, 500)),
          limit,
          error: message,
          stepUpMethod: authCheck.stepUpMethod,
        },
        request,
      });
      return NextResponse.json({ error: message }, { status: 400, headers: { 'x-correlation-id': correlationId } });
    }

    const result = (data ?? {}) as {
      rows?: unknown[];
      rowCount?: number;
      truncated?: boolean;
      durationMs?: number;
    };
    const safeRows = redactSensitiveObject(Array.isArray(result.rows) ? result.rows : []);
    const rowCount = Number(result.rowCount ?? (Array.isArray(safeRows) ? safeRows.length : 0));
    const truncated = Boolean(result.truncated);
    const durationMs = Number(result.durationMs ?? 0);

    await recordDeveloperAudit(supabase, {
      actorUid: user.uid,
      actorEmail: user.email,
      action: 'developer.database.query',
      targetType: 'sql_console',
      environment,
      correlationId,
      outcome: 'success',
      metadata: {
        sqlPreview: redactSensitiveString(sql.slice(0, 500)),
        limit,
        rowCount,
        truncated,
        durationMs,
        stepUpMethod: authCheck.stepUpMethod,
      },
      request,
    });

    return NextResponse.json(
      { rows: safeRows, rowCount, truncated, durationMs },
      { headers: { 'x-correlation-id': correlationId } }
    );
  } catch (err) {
    const message = redactSensitiveString(err instanceof Error ? err.message : 'Query execution failed');
    await recordDeveloperAudit(supabase, {
      actorUid: user.uid,
      actorEmail: user.email,
      action: 'developer.database.query',
      targetType: 'sql_console',
      environment,
      correlationId,
      outcome: 'failure',
      metadata: {
        sqlPreview: redactSensitiveString(sql.slice(0, 500)),
        error: message,
      },
      request,
    });
    return NextResponse.json({ error: message }, { status: 500, headers: { 'x-correlation-id': correlationId } });
  }
}
