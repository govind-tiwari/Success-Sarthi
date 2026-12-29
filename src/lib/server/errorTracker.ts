import 'server-only';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveAppEnvironment } from '@/lib/config/environment';
import { redactSensitiveObject, redactSensitiveString } from './devRedaction';

export type DeveloperErrorSeverity = 'critical' | 'error' | 'warning';

export interface CaptureDeveloperErrorParams {
  correlationId?: string;
  environment?: string;
  severity?: DeveloperErrorSeverity;
  errorType: string;
  message: string;
  component: string;
  route?: string;
  sourceLocation?: string | null;
  stackTrace?: string | null;
  context?: Record<string, unknown>;
}

export interface CaptureDeveloperErrorResult {
  ok: boolean;
  id?: string;
  deduplicated?: boolean;
  error?: string;
}

function normalizeForFingerprint(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, '<uuid>')
    .replace(/\b[0-9a-f]{24,}\b/g, '<hex>')
    .replace(/\b\d+\b/g, '<num>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

export function computeErrorFingerprint(
  errorType: string,
  component: string,
  route: string,
  message: string
): string {
  const canonical = [
    normalizeForFingerprint(errorType),
    normalizeForFingerprint(component),
    normalizeForFingerprint(route),
    normalizeForFingerprint(message),
  ].join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export async function captureDeveloperError(
  supabase: SupabaseClient | null | undefined,
  params: CaptureDeveloperErrorParams
): Promise<CaptureDeveloperErrorResult> {
  if (!supabase) {
    return { ok: false, error: 'Supabase client unavailable' };
  }

  try {
    const environment = String(params.environment || resolveAppEnvironment() || 'uat').slice(0, 40);
    const severity: DeveloperErrorSeverity =
      params.severity === 'critical' || params.severity === 'warning' ? params.severity : 'error';
    const errorType = redactSensitiveString(String(params.errorType || 'Error')).slice(0, 120);
    const component = redactSensitiveString(String(params.component || 'server')).slice(0, 120);
    const route = redactSensitiveString(String(params.route || '')).slice(0, 240);
    const message = redactSensitiveString(String(params.message || 'Unknown error')).slice(0, 1_500);
    const correlationId = String(params.correlationId || crypto.randomUUID()).slice(0, 128);
    const fingerprint = computeErrorFingerprint(errorType, component, route, message);
    const sourceLocation = params.sourceLocation
      ? redactSensitiveString(params.sourceLocation).slice(0, 300)
      : null;
    const stackTrace = params.stackTrace
      ? redactSensitiveString(params.stackTrace).slice(0, 4_000)
      : null;
    const safeContext = redactSensitiveObject(params.context ?? {});
    const contextJson =
      safeContext && typeof safeContext === 'object' && !Array.isArray(safeContext)
        ? safeContext
        : { value: safeContext };
    const nowIso = new Date().toISOString();

    const { data: existing, error: lookupError } = await supabase
      .from('developer_error_events')
      .select('id, occurrences, affected_requests, severity')
      .eq('fingerprint', fingerprint)
      .eq('environment', environment)
      .eq('status', 'open')
      .order('last_seen_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!lookupError && existing?.id) {
      const nextOccurrences = Number(existing.occurrences || 1) + 1;
      const nextAffected = Number(existing.affected_requests || 1) + 1;
      const severityRank: Record<DeveloperErrorSeverity, number> = {
        warning: 1,
        error: 2,
        critical: 3,
      };
      const existingSeverity = (existing.severity as DeveloperErrorSeverity) || 'error';
      const upgradedSeverity =
        severityRank[severity] > (severityRank[existingSeverity] ?? 2) ? severity : existingSeverity;

      const { error: updateError } = await supabase
        .from('developer_error_events')
        .update({
          correlation_id: correlationId,
          severity: upgradedSeverity,
          occurrences: nextOccurrences,
          affected_requests: nextAffected,
          last_seen_at: nowIso,
          context_json: contextJson,
        })
        .eq('id', existing.id);

      if (updateError) {
        return { ok: false, error: redactSensitiveString(updateError.message) };
      }
      return { ok: true, id: String(existing.id), deduplicated: true };
    }

    const { data: inserted, error: insertError } = await supabase
      .from('developer_error_events')
      .insert({
        correlation_id: correlationId,
        fingerprint,
        environment,
        severity,
        error_type: errorType,
        message,
        component,
        route,
        source_location: sourceLocation,
        stack_trace: stackTrace,
        context_json: contextJson,
        occurrences: 1,
        affected_requests: 1,
        status: 'open',
        first_seen_at: nowIso,
        last_seen_at: nowIso,
      })
      .select('id')
      .maybeSingle();

    if (insertError) {
      return { ok: false, error: redactSensitiveString(insertError.message) };
    }

    return { ok: true, id: inserted?.id ? String(inserted.id) : undefined, deduplicated: false };
  } catch (err) {
    return {
      ok: false,
      error: redactSensitiveString(err instanceof Error ? err.message : 'Failed to capture error'),
    };
  }
}
