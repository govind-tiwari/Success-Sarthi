import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import {
  deleteConfigEntry,
  listConfigEntries,
  rollbackConfigEntry,
  toggleConfigEntry,
  upsertConfigEntry,
  type ConfigEnvironment,
} from '@/lib/server/devConfigStore';
import { redactSensitiveString } from '@/lib/server/devRedaction';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_ENVS: ConfigEnvironment[] = ['uat', 'production', 'shared'];

function parseConfigEnv(raw: string | null | undefined, fallback?: ConfigEnvironment): ConfigEnvironment | null {
  const val = String(raw ?? '').trim().toLowerCase();
  if (!val) return fallback ?? null;
  if (val === 'uat' || val === 'production' || val === 'shared') return val;
  return null;
}

async function logDenied(
  supabase: NonNullable<ReturnType<typeof getServerSupabaseForUat>['supabase']>,
  request: Request,
  action: string,
  environment: string,
  correlationId: string,
  status: number
) {
  if (status !== 403 && status !== 428) return;
  const caller = await verifyFirebaseBearerToken(request);
  void recordDeveloperAudit(supabase, {
    actorUid: caller?.uid || 'anonymous',
    actorEmail: caller?.email ?? null,
    action,
    targetType: 'config',
    environment,
    correlationId,
    outcome: 'denied',
    metadata: { status },
    request,
  });
}

export async function GET(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireDeveloperSuperAdmin(supabase, request);
  if (authCheck.errorResponse || !authCheck.user) {
    if (authCheck.errorResponse) {
      await logDenied(supabase, request, 'developer.config.read', resolveAppEnvironment(), correlationId, authCheck.errorResponse.status);
    }
    return authCheck.errorResponse!;
  }

  const url = new URL(request.url);
  const envParam = url.searchParams.get('env');
  const env = parseConfigEnv(envParam, 'shared');
  if (!env || !VALID_ENVS.includes(env)) {
    return NextResponse.json(
      { error: 'env must be one of: uat, production, shared.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  try {
    const result = await listConfigEntries(supabase, env);
    return NextResponse.json(
      {
        environment: env,
        masterKeyPersistent: result.masterKeyInfo.isPersistent,
        masterKeySource: result.masterKeyInfo.source,
        entries: result.entries,
      },
      { headers: { 'x-correlation-id': correlationId } }
    );
  } catch (err) {
    const message = redactSensitiveString(err instanceof Error ? err.message : 'Failed to list config entries');
    return NextResponse.json({ error: message }, { status: 500, headers: { 'x-correlation-id': correlationId } });
  }
}

export async function POST(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireDeveloperSuperAdmin(supabase, request, { requireStepUp: true });
  if (authCheck.errorResponse || !authCheck.user) {
    if (authCheck.errorResponse) {
      await logDenied(supabase, request, 'developer.config.upsert', resolveAppEnvironment(), correlationId, authCheck.errorResponse.status);
    }
    return authCheck.errorResponse!;
  }

  const body = (await request.json().catch(() => null)) as {
    key?: string;
    configKey?: string;
    environment?: string;
    value?: string;
    category?: string;
    isSecret?: boolean;
    description?: string;
    requiresRestart?: boolean;
    isEnabled?: boolean;
  } | null;

  const configKey = String(body?.key ?? body?.configKey ?? '').trim().toUpperCase();
  const environment = parseConfigEnv(body?.environment);
  if (!configKey || !environment) {
    return NextResponse.json(
      { error: 'key and environment (uat | production | shared) are required.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  try {
    const entry = await upsertConfigEntry(supabase, {
      configKey,
      environment,
      value: typeof body?.value === 'string' ? body.value : '',
      category: body?.category,
      isSecret: body?.isSecret,
      description: body?.description,
      requiresRestart: body?.requiresRestart,
      isEnabled: body?.isEnabled,
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
    });

    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: 'developer.config.upsert',
      targetType: 'config',
      targetId: entry.configKey,
      environment: entry.environment,
      correlationId,
      outcome: 'success',
      metadata: {
        category: entry.category,
        isSecret: entry.isSecret,
        version: entry.version,
        requiresRestart: entry.requiresRestart,
        isEnabled: entry.isEnabled,
        stepUpMethod: authCheck.stepUpMethod,
      },
      request,
    });

    return NextResponse.json({ ok: true, entry }, { headers: { 'x-correlation-id': correlationId } });
  } catch (err) {
    const message = redactSensitiveString(err instanceof Error ? err.message : 'Failed to save config entry');
    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: 'developer.config.upsert',
      targetType: 'config',
      targetId: configKey,
      environment,
      correlationId,
      outcome: 'failure',
      metadata: { error: message },
      request,
    });
    return NextResponse.json({ error: message }, { status: 400, headers: { 'x-correlation-id': correlationId } });
  }
}

export async function PATCH(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireDeveloperSuperAdmin(supabase, request, { requireStepUp: true });
  if (authCheck.errorResponse || !authCheck.user) {
    if (authCheck.errorResponse) {
      await logDenied(supabase, request, 'developer.config.patch', resolveAppEnvironment(), correlationId, authCheck.errorResponse.status);
    }
    return authCheck.errorResponse!;
  }

  const body = (await request.json().catch(() => null)) as {
    key?: string;
    configKey?: string;
    environment?: string;
    action?: string;
    isEnabled?: boolean;
    historyId?: string;
    targetVersion?: number;
  } | null;

  const configKey = String(body?.key ?? body?.configKey ?? '').trim().toUpperCase();
  const environment = parseConfigEnv(body?.environment);
  const action = body?.action;

  if (!configKey || !environment || (action !== 'toggle' && action !== 'rollback')) {
    return NextResponse.json(
      { error: 'key, environment (uat | production | shared), and action ("toggle" | "rollback") are required.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  try {
    if (action === 'toggle') {
      if (typeof body?.isEnabled !== 'boolean') {
        return NextResponse.json(
          { error: 'isEnabled boolean is required for toggle action.' },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
      }
      const entry = await toggleConfigEntry(supabase, {
        configKey,
        environment,
        isEnabled: body.isEnabled,
        actorUid: authCheck.user.uid,
        actorEmail: authCheck.user.email,
      });

      await recordDeveloperAudit(supabase, {
        actorUid: authCheck.user.uid,
        actorEmail: authCheck.user.email,
        action: 'developer.config.toggle',
        targetType: 'config',
        targetId: entry.configKey,
        environment: entry.environment,
        correlationId,
        outcome: 'success',
        metadata: { isEnabled: entry.isEnabled, version: entry.version, stepUpMethod: authCheck.stepUpMethod },
        request,
      });

      return NextResponse.json({ ok: true, entry }, { headers: { 'x-correlation-id': correlationId } });
    }

    // Rollback
    let historyId = typeof body?.historyId === 'string' && body.historyId.trim() ? body.historyId.trim() : undefined;
    if (!historyId && body?.targetVersion !== undefined) {
      const targetVersion = Number(body.targetVersion);
      if (!Number.isInteger(targetVersion) || targetVersion < 1) {
        return NextResponse.json(
          { error: 'targetVersion must be a positive integer.' },
          { status: 400, headers: { 'x-correlation-id': correlationId } }
        );
      }

      // developer_config_history stores version N's encrypted snapshot under row version = N + 1.
      const { data: histRow, error: histErr } = await supabase
        .from('developer_config_history')
        .select('id')
        .eq('config_key', configKey)
        .eq('environment', environment)
        .eq('version', targetVersion + 1)
        .not('prev_encrypted_value', 'is', null)
        .maybeSingle();

      if (histErr) {
        const message = redactSensitiveString(histErr.message);
        await recordDeveloperAudit(supabase, {
          actorUid: authCheck.user.uid,
          actorEmail: authCheck.user.email,
          action: 'developer.config.rollback',
          targetType: 'config',
          targetId: configKey,
          environment,
          correlationId,
          outcome: 'failure',
          metadata: { targetVersion, error: message },
          request,
        });
        return NextResponse.json({ error: message }, { status: 500, headers: { 'x-correlation-id': correlationId } });
      }

      if (!histRow?.id) {
        await recordDeveloperAudit(supabase, {
          actorUid: authCheck.user.uid,
          actorEmail: authCheck.user.email,
          action: 'developer.config.rollback',
          targetType: 'config',
          targetId: configKey,
          environment,
          correlationId,
          outcome: 'failure',
          metadata: { targetVersion, error: 'rollback_snapshot_not_found' },
          request,
        });
        return NextResponse.json(
          { error: `No rollback snapshot found for ${configKey} (${environment}) version ${targetVersion}.` },
          { status: 404, headers: { 'x-correlation-id': correlationId } }
        );
      }

      historyId = String(histRow.id);
    }

    const entry = await rollbackConfigEntry(supabase, {
      configKey,
      environment,
      historyId,
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
    });

    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: 'developer.config.rollback',
      targetType: 'config',
      targetId: entry.configKey,
      environment: entry.environment,
      correlationId,
      outcome: 'success',
      metadata: { version: entry.version, historyId: historyId ?? null, stepUpMethod: authCheck.stepUpMethod },
      request,
    });

    return NextResponse.json({ ok: true, entry }, { headers: { 'x-correlation-id': correlationId } });
  } catch (err) {
    const message = redactSensitiveString(err instanceof Error ? err.message : 'Config update failed');
    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: `developer.config.${action}`,
      targetType: 'config',
      targetId: configKey,
      environment,
      correlationId,
      outcome: 'failure',
      metadata: { error: message },
      request,
    });
    return NextResponse.json({ error: message }, { status: 400, headers: { 'x-correlation-id': correlationId } });
  }
}

export async function DELETE(request: Request) {
  const correlationId = getOrCreateCorrelationId(request);
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const authCheck = await requireDeveloperSuperAdmin(supabase, request, { requireStepUp: true });
  if (authCheck.errorResponse || !authCheck.user) {
    if (authCheck.errorResponse) {
      await logDenied(supabase, request, 'developer.config.delete', resolveAppEnvironment(), correlationId, authCheck.errorResponse.status);
    }
    return authCheck.errorResponse!;
  }

  const url = new URL(request.url);
  const configKey = String(url.searchParams.get('key') ?? url.searchParams.get('configKey') ?? '').trim().toUpperCase();
  const environment = parseConfigEnv(url.searchParams.get('env'));

  if (!configKey || !environment) {
    return NextResponse.json(
      { error: 'Query params key and env (uat | production | shared) are required.' },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  try {
    const result = await deleteConfigEntry(supabase, {
      configKey,
      environment,
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
    });

    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: 'developer.config.delete',
      targetType: 'config',
      targetId: configKey,
      environment,
      correlationId,
      outcome: 'success',
      metadata: { deleted: result.deleted, stepUpMethod: authCheck.stepUpMethod },
      request,
    });

    return NextResponse.json({ ok: true, ...result }, { headers: { 'x-correlation-id': correlationId } });
  } catch (err) {
    const message = redactSensitiveString(err instanceof Error ? err.message : 'Failed to delete config entry');
    await recordDeveloperAudit(supabase, {
      actorUid: authCheck.user.uid,
      actorEmail: authCheck.user.email,
      action: 'developer.config.delete',
      targetType: 'config',
      targetId: configKey,
      environment,
      correlationId,
      outcome: 'failure',
      metadata: { error: message },
      request,
    });
    return NextResponse.json({ error: message }, { status: 400, headers: { 'x-correlation-id': correlationId } });
  }
}
