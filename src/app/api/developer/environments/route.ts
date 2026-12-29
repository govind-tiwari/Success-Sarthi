import { NextResponse } from 'next/server';
import packageJson from '../../../../../package.json';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import { decryptSecret } from '@/lib/server/devCrypto';
import { redactSensitiveString } from '@/lib/server/devRedaction';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface VercelDeploymentItem {
  id: string;
  url: string;
  state: string;
  target: string | null;
  createdAt: string;
  commitMessage: string;
}

async function resolveScopedConfigValue(
  supabase: NonNullable<ReturnType<typeof getServerSupabaseForUat>['supabase']>,
  key: string,
  currentEnv: string
): Promise<string> {
  const fromEnv = process.env[key]?.trim();
  if (fromEnv) return fromEnv;

  try {
    const allowedEnvs = currentEnv === 'shared' ? ['shared'] : [currentEnv, 'shared'];
    const { data, error } = await supabase
      .from('developer_config_entries')
      .select('environment, encrypted_value, iv, auth_tag')
      .eq('config_key', key)
      .in('environment', allowedEnvs)
      .eq('is_enabled', true);

    if (error || !data || data.length === 0) return '';

    const preferred =
      data.find((row) => row.environment === currentEnv) ??
      data.find((row) => row.environment === 'shared');

    if (!preferred?.encrypted_value || !preferred?.iv || !preferred?.auth_tag) {
      return '';
    }

    return decryptSecret({
      ciphertext: String(preferred.encrypted_value),
      iv: String(preferred.iv),
      authTag: String(preferred.auth_tag),
    }).trim();
  } catch {
    return '';
  }
}

export async function GET(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const currentEnvironment = resolveAppEnvironment();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireDeveloperSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) {
    if (authCheck.errorResponse?.status === 403 || authCheck.errorResponse?.status === 428) {
      const caller = await verifyFirebaseBearerToken(request);
      void recordDeveloperAudit(supabase, {
        actorUid: caller?.uid || 'anonymous',
        actorEmail: caller?.email ?? null,
        action: 'developer.environments.read',
        targetType: 'environment',
        environment: currentEnvironment,
        correlationId,
        outcome: 'denied',
        metadata: { status: authCheck.errorResponse.status },
        request,
      });
    }
    return authCheck.errorResponse!;
  }

  const appVersion = String(packageJson?.version || process.env.npm_package_version || '1.0.0');
  const nodeVersion = process.version;
  const nextVersion = String(packageJson?.dependencies?.next || 'unknown');

  const [vercelToken, vercelProjectId, vercelTeamId] = await Promise.all([
    resolveScopedConfigValue(supabase, 'VERCEL_TOKEN', currentEnvironment),
    resolveScopedConfigValue(supabase, 'VERCEL_PROJECT_ID', currentEnvironment),
    resolveScopedConfigValue(supabase, 'VERCEL_TEAM_ID', currentEnvironment),
  ]);

  if (!vercelToken || !vercelProjectId) {
    return NextResponse.json(
      {
        currentEnvironment,
        appVersion,
        nodeVersion,
        nextVersion,
        vercelConfigured: false,
        deployments: [] as VercelDeploymentItem[],
      },
      { headers: { 'x-correlation-id': correlationId } }
    );
  }

  try {
    const apiUrl = new URL('https://api.vercel.com/v6/deployments');
    apiUrl.searchParams.set('projectId', vercelProjectId);
    apiUrl.searchParams.set('limit', '10');
    if (vercelTeamId) {
      apiUrl.searchParams.set('teamId', vercelTeamId);
    }

    const res = await fetch(apiUrl.toString(), {
      headers: { Authorization: `Bearer ${vercelToken}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          currentEnvironment,
          appVersion,
          nodeVersion,
          nextVersion,
          vercelConfigured: true,
          vercelError: `Vercel API returned HTTP ${res.status}.`,
          deployments: [] as VercelDeploymentItem[],
        },
        { headers: { 'x-correlation-id': correlationId } }
      );
    }

    const data = (await res.json().catch(() => null)) as {
      deployments?: Array<{
        uid?: string;
        id?: string;
        url?: string;
        state?: string;
        readyState?: string;
        target?: string | null;
        created?: number;
        createdAt?: number;
        meta?: { githubCommitMessage?: string; gitCommitMessage?: string };
      }>;
    } | null;

    const deployments: VercelDeploymentItem[] = (data?.deployments ?? []).map((dep) => {
      const ts = typeof dep.created === 'number' ? dep.created : typeof dep.createdAt === 'number' ? dep.createdAt : Date.now();
      return {
        id: String(dep.uid || dep.id || ''),
        url: dep.url ? `https://${dep.url.replace(/^https?:\/\//, '')}` : '',
        state: String(dep.state || dep.readyState || 'UNKNOWN'),
        target: dep.target ? String(dep.target) : null,
        createdAt: new Date(ts).toISOString(),
        commitMessage: String(dep.meta?.githubCommitMessage || dep.meta?.gitCommitMessage || '').slice(0, 200),
      };
    });

    return NextResponse.json(
      {
        currentEnvironment,
        appVersion,
        nodeVersion,
        nextVersion,
        vercelConfigured: true,
        deployments,
      },
      { headers: { 'x-correlation-id': correlationId } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        currentEnvironment,
        appVersion,
        nodeVersion,
        nextVersion,
        vercelConfigured: true,
        vercelError: redactSensitiveString(err instanceof Error ? err.message : 'Failed to fetch Vercel deployments'),
        deployments: [] as VercelDeploymentItem[],
      },
      { headers: { 'x-correlation-id': correlationId } }
    );
  }
}
