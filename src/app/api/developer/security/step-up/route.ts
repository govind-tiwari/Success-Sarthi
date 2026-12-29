import { NextResponse } from 'next/server';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { getServerSupabaseForUat, requireDeveloperSuperAdmin, verifyFirebaseBearerToken } from '@/lib/server/auth';
import { enforceDevRateLimit, getOrCreateCorrelationId, recordDeveloperAudit } from '@/lib/server/devAudit';
import {
  isDeveloperMfaConfigured,
  MAX_STEPUP_TTL_MS,
  signStepUpToken,
  verifyTotpCode,
} from '@/lib/server/devCrypto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RECENT_AUTH_MAX_AGE_SEC = 300; // 5 minutes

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
        action: 'developer.step_up.verify',
        targetType: 'security',
        targetId: 'step_up',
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
  const rate = enforceDevRateLimit(`dev-stepup:${user.uid}`, 10, 5 * 60_000);
  if (!rate.allowed) {
    await recordDeveloperAudit(supabase, {
      actorUid: user.uid,
      actorEmail: user.email,
      action: 'developer.step_up.verify',
      targetType: 'security',
      targetId: 'step_up',
      environment,
      correlationId,
      outcome: 'denied',
      metadata: { reason: 'rate_limited', retryAfterSec: rate.retryAfterSec },
      request,
    });
    return NextResponse.json(
      { error: 'Too many step-up verification attempts. Please wait before trying again.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec), 'x-correlation-id': correlationId } }
    );
  }

  const body = (await request.json().catch(() => null)) as {
    method?: string;
    code?: string;
  } | null;

  const method = body?.method === 'totp' || body?.method === 'recent_auth' ? body.method : null;
  const mfaConfigured = isDeveloperMfaConfigured();

  if (!method) {
    return NextResponse.json(
      { error: 'method must be "totp" or "recent_auth".', mfaConfigured },
      { status: 400, headers: { 'x-correlation-id': correlationId } }
    );
  }

  if (mfaConfigured) {
    if (method !== 'totp') {
      await recordDeveloperAudit(supabase, {
        actorUid: user.uid,
        actorEmail: user.email,
        action: 'developer.step_up.verify',
        targetType: 'security',
        targetId: 'step_up',
        environment,
        correlationId,
        outcome: 'denied',
        metadata: { method, reason: 'totp_required' },
        request,
      });
      return NextResponse.json(
        { error: 'TOTP MFA is configured. Please verify with your 6-digit authenticator code.', mfaConfigured: true },
        { status: 403, headers: { 'x-correlation-id': correlationId } }
      );
    }

    const secret = process.env.DEVELOPER_MFA_TOTP_SECRET?.trim() || '';
    const code = typeof body?.code === 'string' ? body.code : '';
    if (!verifyTotpCode(secret, code)) {
      await recordDeveloperAudit(supabase, {
        actorUid: user.uid,
        actorEmail: user.email,
        action: 'developer.step_up.verify',
        targetType: 'security',
        targetId: 'step_up',
        environment,
        correlationId,
        outcome: 'denied',
        metadata: { method: 'totp', reason: 'invalid_code' },
        request,
      });
      return NextResponse.json(
        { error: 'Invalid or expired TOTP verification code.', mfaConfigured: true },
        { status: 403, headers: { 'x-correlation-id': correlationId } }
      );
    }
  } else {
    if (method !== 'recent_auth') {
      return NextResponse.json(
        { error: 'TOTP MFA is not configured. Use method "recent_auth" after re-authenticating.', mfaConfigured: false },
        { status: 400, headers: { 'x-correlation-id': correlationId } }
      );
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const isFresh =
      typeof user.authTimeSec === 'number' &&
      Number.isFinite(user.authTimeSec) &&
      user.authTimeSec <= nowSec + 60 &&
      nowSec - user.authTimeSec <= RECENT_AUTH_MAX_AGE_SEC;

    if (!isFresh) {
      await recordDeveloperAudit(supabase, {
        actorUid: user.uid,
        actorEmail: user.email,
        action: 'developer.step_up.verify',
        targetType: 'security',
        targetId: 'step_up',
        environment,
        correlationId,
        outcome: 'denied',
        metadata: {
          method: 'recent_auth',
          reason: 'stale_auth_time',
          authAgeSec:
            typeof user.authTimeSec === 'number' && Number.isFinite(user.authTimeSec)
              ? nowSec - user.authTimeSec
              : null,
        },
        request,
      });
      return NextResponse.json(
        {
          error: 'Your session authentication is older than 5 minutes. Please sign in again to continue.',
          mfaConfigured: false,
        },
        { status: 403, headers: { 'x-correlation-id': correlationId } }
      );
    }
  }

  const token = signStepUpToken({
    uid: user.uid,
    email: user.email || '',
    method,
    ttlMs: MAX_STEPUP_TTL_MS,
  });
  const expiresAt = new Date(Date.now() + MAX_STEPUP_TTL_MS).toISOString();

  await recordDeveloperAudit(supabase, {
    actorUid: user.uid,
    actorEmail: user.email,
    action: 'developer.step_up.verify',
    targetType: 'security',
    targetId: 'step_up',
    environment,
    correlationId,
    outcome: 'success',
    metadata: { method, mfaConfigured, expiresAt },
    request,
  });

  return NextResponse.json(
    { ok: true, token, method, expiresAt, mfaConfigured },
    { headers: { 'x-correlation-id': correlationId } }
  );
}
