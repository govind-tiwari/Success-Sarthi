import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { enforceDevRateLimit, getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import { testIntegrationConnection, type IntegrationKey } from '@/lib/server/devConfigStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_INTEGRATIONS: IntegrationKey[] = [
  'supabase',
  'r2',
  'fcm',
  'resend',
  'gemini',
  'vercel',
  'firebase',
];

export async function POST(request: Request) {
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
        action: 'developer.config.test',
        targetType: 'integration',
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
  const rate = enforceDevRateLimit(`dev-config-test:${user.uid}`, 20, 5 * 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded for connection tests. Please wait before retrying.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec), 'x-correlation-id': correlationId } }
    );
  }

  const body = (await request.json().catch(() => null)) as { integration?: string } | null;
  const integration = String(body?.integration || '').trim().toLowerCase() as IntegrationKey;
  if (!VALID_INTEGRATIONS.includes(integration)) {
    return NextResponse.json(
      { error: `integration must be one of: ${VALID_INTEGRATIONS.join(', ')}.` },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  const result = await testIntegrationConnection(supabase, integration);

  await recordDeveloperAudit(supabase, {
    actorUid: user.uid,
    actorEmail: user.email,
    action: 'developer.config.test',
    targetType: 'integration',
    targetId: integration,
    environment,
    correlationId,
    outcome: result.status === 'failed' ? 'failure' : 'success',
    metadata: { status: result.status, latencyMs: result.latencyMs },
    request,
  });

  return NextResponse.json(
    {
      ok: result.status === 'healthy',
      status: result.status,
      latencyMs: result.latencyMs,
      message: result.message,
      integration: result.integration,
      details: result.details,
      checkedAt: result.checkedAt,
    },
    { headers: { 'x-correlation-id': correlationId } }
  );
}
