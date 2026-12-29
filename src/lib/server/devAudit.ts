import 'server-only';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import type { AuthorizedUserContext } from './auth';
import {
  DEVELOPER_STEPUP_HEADER,
  isDeveloperMfaConfigured,
  verifyStepUpToken,
} from './devCrypto';
import { redactSensitiveObject, redactSensitiveString } from './devRedaction';
import { extractClientIp } from './impersonation';

const RECENT_AUTH_MAX_AGE_SEC = 300; // 5 minutes
const CORRELATION_ID_RE = /^[A-Za-z0-9._:-]{8,128}$/;

export type DeveloperAuditOutcome = 'success' | 'failure' | 'denied';

export interface DeveloperAuditEntry {
  actorUid: string;
  actorEmail?: string | null;
  action: string;
  targetType: string;
  targetId?: string;
  environment: string;
  correlationId?: string;
  outcome: DeveloperAuditOutcome;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  request?: Request;
}

export async function recordDeveloperAudit(
  supabase: SupabaseClient,
  entry: DeveloperAuditEntry
): Promise<{ ok: boolean; error?: string }> {
  try {
    const safeMetadata = redactSensitiveObject(entry.metadata ?? {});
    const correlationId =
      entry.correlationId || (entry.request ? getOrCreateCorrelationId(entry.request) : '');
    const ipAddress =
      entry.ipAddress !== undefined
        ? entry.ipAddress
        : entry.request
          ? extractClientIp(entry.request)
          : null;

    const { error } = await supabase.from('developer_audit_logs').insert({
      actor_uid: String(entry.actorUid || 'unknown').slice(0, 128),
      actor_email: entry.actorEmail ? String(entry.actorEmail).slice(0, 160) : null,
      action: String(entry.action || 'unknown').slice(0, 120),
      target_type: String(entry.targetType || 'system').slice(0, 80),
      target_id: String(entry.targetId || '').slice(0, 200),
      environment: String(entry.environment || 'shared').slice(0, 40),
      correlation_id: String(correlationId || '').slice(0, 128),
      outcome: entry.outcome,
      metadata_json:
        safeMetadata && typeof safeMetadata === 'object' && !Array.isArray(safeMetadata)
          ? safeMetadata
          : { value: safeMetadata },
      ip_address: ipAddress ? String(ipAddress).slice(0, 64) : null,
    });

    if (error) {
      return { ok: false, error: redactSensitiveString(error.message) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: redactSensitiveString(err instanceof Error ? err.message : 'Audit log write failed'),
    };
  }
}

export interface DeveloperStepUpResult {
  ok: boolean;
  method?: 'totp' | 'recent_auth';
  errorResponse?: NextResponse;
}

export function requireDeveloperStepUp(
  request: Request,
  user: Pick<AuthorizedUserContext, 'uid' | 'authTimeSec'>
): DeveloperStepUpResult {
  const mfaConfigured = isDeveloperMfaConfigured();
  const headerToken = request.headers.get(DEVELOPER_STEPUP_HEADER)?.trim() || null;

  if (headerToken) {
    const verified = verifyStepUpToken(headerToken, user.uid);
    if (verified.valid && verified.method) {
      if (mfaConfigured && verified.method !== 'totp') {
        return {
          ok: false,
          errorResponse: NextResponse.json(
            {
              error: 'TOTP MFA verification is required for this sensitive developer action.',
              stepUpRequired: true,
              mfaConfigured: true,
            },
            { status: 428 }
          ),
        };
      }
      return { ok: true, method: verified.method };
    }
  }

  // Fallback to recent Firebase auth ONLY when TOTP MFA is not configured.
  if (!mfaConfigured && typeof user.authTimeSec === 'number' && Number.isFinite(user.authTimeSec)) {
    const nowSec = Math.floor(Date.now() / 1000);
    if (user.authTimeSec <= nowSec + 60 && nowSec - user.authTimeSec <= RECENT_AUTH_MAX_AGE_SEC) {
      return { ok: true, method: 'recent_auth' };
    }
  }

  return {
    ok: false,
    errorResponse: NextResponse.json(
      {
        error: mfaConfigured
          ? 'Fresh TOTP MFA step-up verification is required to perform this action.'
          : 'Recent re-authentication (within 5 minutes) or step-up verification is required to perform this action.',
        stepUpRequired: true,
        mfaConfigured,
      },
      { status: 428 }
    ),
  };
}

const RATE_LIMIT_MAX_BUCKETS = 2_000;
const rateLimitBuckets = new Map<string, number[]>();

export function enforceDevRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const safeWindow = Math.max(1_000, windowMs);
  const safeMax = Math.max(1, Math.floor(maxRequests));
  const cutoff = now - safeWindow;

  const existing = rateLimitBuckets.get(bucketKey) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= safeMax) {
    rateLimitBuckets.set(bucketKey, active);
    const oldest = active[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + safeWindow - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  active.push(now);
  if (!rateLimitBuckets.has(bucketKey) && rateLimitBuckets.size >= RATE_LIMIT_MAX_BUCKETS) {
    const oldestKey = rateLimitBuckets.keys().next().value;
    if (oldestKey) rateLimitBuckets.delete(oldestKey);
  }
  rateLimitBuckets.set(bucketKey, active);
  return { allowed: true, retryAfterSec: 0 };
}

export function getOrCreateCorrelationId(request: Request): string {
  const incoming = request.headers.get('x-correlation-id')?.trim();
  if (incoming && CORRELATION_ID_RE.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}
