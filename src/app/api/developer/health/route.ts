import { NextResponse } from 'next/server';
import packageJson from '../../../../../package.json';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import { testIntegrationConnection, type IntegrationKey } from '@/lib/server/devConfigStore';
import { isDeveloperMfaConfigured } from '@/lib/server/devCrypto';
import { redactSensitiveString } from '@/lib/server/devRedaction';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ServiceHealthStatus = 'healthy' | 'degraded' | 'unavailable' | 'unknown';

interface ServiceDefinition {
  id: IntegrationKey;
  label: string;
}

const HEALTH_SERVICES: ServiceDefinition[] = [
  { id: 'supabase', label: 'Supabase Postgres' },
  { id: 'r2', label: 'Cloudflare R2 Storage' },
  { id: 'fcm', label: 'Firebase Cloud Messaging' },
  { id: 'resend', label: 'Resend Email' },
  { id: 'gemini', label: 'Gemini AI' },
  { id: 'firebase', label: 'Firebase Auth' },
  { id: 'vercel', label: 'Vercel Platform API' },
];

function mapIntegrationStatus(status: 'healthy' | 'degraded' | 'failed' | 'unconfigured'): ServiceHealthStatus {
  switch (status) {
    case 'healthy':
      return 'healthy';
    case 'degraded':
      return 'degraded';
    case 'failed':
      return 'unavailable';
    case 'unconfigured':
    default:
      return 'unknown';
  }
}

export async function GET(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireDeveloperSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) {
    if (authCheck.errorResponse?.status === 403 || authCheck.errorResponse?.status === 428) {
      const caller = await verifyFirebaseBearerToken(request);
      void recordDeveloperAudit(supabase, {
        actorUid: caller?.uid || 'anonymous',
        actorEmail: caller?.email ?? null,
        action: 'developer.health.read',
        targetType: 'system',
        targetId: 'health',
        environment: resolveAppEnvironment(),
        correlationId,
        outcome: 'denied',
        metadata: { status: authCheck.errorResponse.status },
        request,
      });
    }
    return authCheck.errorResponse!;
  }

  const environment = resolveAppEnvironment();
  const appVersion = String(packageJson?.version || process.env.npm_package_version || '1.0.0');
  const mfaConfigured = isDeveloperMfaConfigured();
  const checkedAt = new Date().toISOString();

  const [integrationResults, totalErrRes, criticalErrRes] = await Promise.all([
    Promise.all(HEALTH_SERVICES.map((svc) => testIntegrationConnection(supabase, svc.id))),
    supabase
      .from('developer_error_events')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open'),
    supabase
      .from('developer_error_events')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open')
      .eq('severity', 'critical'),
  ]);

  const services = HEALTH_SERVICES.map((svc, index) => {
    const res = integrationResults[index];
    return {
      id: svc.id,
      label: svc.label,
      status: mapIntegrationStatus(res.status),
      latencyMs: res.latencyMs,
      detail: redactSensitiveString(res.message),
    };
  });

  const unresolvedTotalErrors = totalErrRes.error ? 0 : Number(totalErrRes.count ?? 0);
  const unresolvedCriticalErrors = criticalErrRes.error ? 0 : Number(criticalErrRes.count ?? 0);

  const supabaseService = services.find((s) => s.id === 'supabase');
  let overall: ServiceHealthStatus;
  if (supabaseService?.status === 'unavailable') {
    overall = 'unavailable';
  } else if (
    services.some((s) => s.status === 'unavailable' || s.status === 'degraded') ||
    unresolvedCriticalErrors > 0
  ) {
    overall = 'degraded';
  } else if (services.every((s) => s.status === 'unknown')) {
    overall = 'unknown';
  } else {
    overall = 'healthy';
  }

  return NextResponse.json(
    {
      overall,
      environment,
      appVersion,
      checkedAt,
      unresolvedCriticalErrors,
      unresolvedTotalErrors,
      mfaConfigured,
      services,
    },
    { headers: { 'x-correlation-id': correlationId } }
  );
}
