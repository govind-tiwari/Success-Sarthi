import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Provider-agnostic, server-only SMS layer with an httpSMS adapter.
 *
 * Safety contract:
 * - OFF by default. Sending requires SMS_ENABLED=true AND SMS_PROVIDER=httpsms
 *   AND HTTPSMS_API_KEY AND HTTPSMS_FROM_NUMBER, all server-side env only.
 *   Never add NEXT_PUBLIC_ variants; credentials must not reach web/APK.
 * - httpSMS acceptance (HTTP 200/202, upstream status pending/scheduled) is
 *   only `accepted`/`queued`. It is NEVER reported as sent or delivered.
 *   `sent`/`delivered`/`failed`/`expired` come only from upstream status or
 *   a verified webhook.
 * - No deployment model is chosen here: HTTPSMS_API_BASE_URL may point at
 *   the hosted API or a future self-hosted instance, once approved.
 */

export type SmsLifecycle =
  | 'pending'
  | 'accepted'
  | 'queued'
  | 'processing'
  | 'sent'
  | 'delivered'
  | 'failed'
  | 'expired'
  | 'skipped_unconfigured'
  | 'disabled';

export type SmsErrorCode =
  | 'disabled'
  | 'unconfigured'
  | 'invalid_phone'
  | 'invalid_content'
  | 'invalid_credentials'
  | 'validation'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'network'
  | 'timeout'
  | 'duplicate'
  | 'unknown';

export interface SmsSendInput {
  /** Recipient; Indian 10-digit numbers are normalized with the default CC. */
  to: string;
  content: string;
  /** Stable caller key. Same key is never sent twice by this layer/outbox. */
  idempotencyKey: string;
  schoolId?: string;
  eventType?: string;
  subject?: string;
  payload?: Record<string, unknown>;
}

export interface SmsSendResult {
  status: SmsLifecycle;
  provider: string;
  providerMessageId?: string;
  requestId: string;
  recipient?: string;
  error?: string;
  /** Names of missing/invalid settings when off/unconfigured (never values). */
  missing?: string[];
  errorCode?: SmsErrorCode;
  retryable: boolean;
  duplicate?: boolean;
  retryAfterSeconds?: number;
}

export interface SmsProvider {
  readonly name: string;
  send(input: { to: string; from: string; content: string; requestId: string }): Promise<SmsSendResult>;
}

export interface SmsConfig {
  enabled: boolean;
  provider: string;
  apiBaseUrl: string;
  apiKey: string;
  fromNumber: string;
  webhookSigningKey: string;
  webhookUrl: string;
  defaultCountryCode: string;
  timeoutMs: number;
  maxContentLength: number;
  rateLimitPerMinute: number;
  /** Names of missing/invalid settings (never values), for honest status. */
  missing: string[];
}

type EnvLike = Record<string, string | undefined>;

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function resolveSmsConfig(env: EnvLike = process.env): SmsConfig {
  const enabled = String(env.SMS_ENABLED ?? '').trim().toLowerCase() === 'true';
  const provider = String(env.SMS_PROVIDER ?? '').trim().toLowerCase();
  const apiBaseUrl = String(env.HTTPSMS_API_BASE_URL ?? 'https://api.httpsms.com').trim().replace(/\/+$/, '');
  const apiKey = String(env.HTTPSMS_API_KEY ?? '').trim();
  const fromRaw = String(env.HTTPSMS_FROM_NUMBER ?? '').trim();
  const defaultCountryCode = String(env.SMS_DEFAULT_COUNTRY_CODE ?? '91').replace(/\D/g, '') || '91';
  const fromNumber = normalizeToE164(fromRaw, defaultCountryCode) ?? '';

  const missing: string[] = [];
  if (!enabled) missing.push('SMS_ENABLED');
  if (provider !== 'httpsms') missing.push('SMS_PROVIDER');
  if (!apiKey) missing.push('HTTPSMS_API_KEY');
  if (!fromNumber) missing.push('HTTPSMS_FROM_NUMBER');
  try {
    const url = new URL(apiBaseUrl);
    const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
      missing.push('HTTPSMS_API_BASE_URL');
    }
  } catch {
    missing.push('HTTPSMS_API_BASE_URL');
  }

  return {
    enabled,
    provider,
    apiBaseUrl,
    apiKey,
    fromNumber,
    webhookSigningKey: String(env.HTTPSMS_WEBHOOK_SIGNING_KEY ?? '').trim(),
    webhookUrl: String(env.HTTPSMS_WEBHOOK_URL ?? '').trim(),
    defaultCountryCode,
    timeoutMs: clampInt(env.SMS_TIMEOUT_MS, 10_000, 1_000, 30_000),
    maxContentLength: clampInt(env.SMS_MAX_CONTENT_LENGTH, 1_000, 160, 1_600),
    rateLimitPerMinute: clampInt(env.SMS_RATE_LIMIT_PER_MINUTE, 3, 1, 600),
    missing,
  };
}

export function isSmsConfigured(config: SmsConfig): boolean {
  return config.missing.length === 0;
}

export interface SmsStatusDiagnostics {
  enabled: boolean;
  providerConfigured: boolean;
  configured: boolean;
  /** Names of missing/invalid send settings (never values). */
  missing: string[];
  webhookConfigured: boolean;
  webhookUrlConfigured: boolean;
  /** Names of missing webhook settings (never values). */
  webhookMissing: string[];
  fromNumberConfigured: boolean;
}

/**
 * Staff-facing SMS diagnosis: booleans and missing setting NAMES only.
 * API key, from number, signing key, webhook URL and provider value are
 * never included, so this is safe to return from GET /api/sms/status.
 */
export function smsStatusDiagnostics(
  config: SmsConfig = resolveSmsConfig()
): SmsStatusDiagnostics {
  const webhookMissing: string[] = [];
  if (!config.enabled) webhookMissing.push('SMS_ENABLED');
  if (config.provider !== 'httpsms') webhookMissing.push('SMS_PROVIDER');
  if (!config.webhookSigningKey) webhookMissing.push('HTTPSMS_WEBHOOK_SIGNING_KEY');
  if (!config.webhookUrl) webhookMissing.push('HTTPSMS_WEBHOOK_URL');
  return {
    enabled: config.enabled,
    providerConfigured: config.provider === 'httpsms',
    configured: isSmsConfigured(config),
    missing: [...config.missing],
    webhookConfigured: Boolean(config.webhookSigningKey),
    webhookUrlConfigured: Boolean(config.webhookUrl),
    webhookMissing,
    fromNumberConfigured: Boolean(config.fromNumber),
  };
}

/** Strict E.164 normalization. Returns null instead of guessing. */
export function normalizeToE164(raw: string, defaultCountryCode = '91'): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim().replace(/[\s\-()]/g, '');
  if (!value) return null;
  if (value.startsWith('00')) value = `+${value.slice(2)}`;
  const cc = String(defaultCountryCode).replace(/\D/g, '');
  if (!value.startsWith('+')) {
    if (!/^\d+$/.test(value)) return null;
    if (cc === '91') {
      if (/^[6-9]\d{9}$/.test(value)) value = `+91${value}`;
      else if (/^0[6-9]\d{9}$/.test(value)) value = `+91${value.slice(1)}`;
      else if (/^91[6-9]\d{9}$/.test(value)) value = `+${value}`;
      else return null;
    } else if (cc && value.startsWith(cc) && value.length > cc.length + 6) {
      value = `+${value}`;
    } else {
      return null;
    }
  }
  if (!/^\+[1-9]\d{7,14}$/.test(value)) return null;
  // Indian mobiles must be +91 followed by 10 digits starting 6-9.
  if (value.startsWith('+91') && !/^\+91[6-9]\d{9}$/.test(value)) return null;
  return value;
}

export function validateSmsContent(
  content: string,
  maxLength: number
): { ok: true; content: string } | { ok: false; error: string } {
  const value = typeof content === 'string' ? content.trim() : '';
  if (!value) return { ok: false, error: 'SMS content must not be empty.' };
  if (value.length > maxLength) {
    return { ok: false, error: `SMS content exceeds ${maxLength} characters.` };
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) {
    return { ok: false, error: 'SMS content contains unsupported control characters.' };
  }
  return { ok: true, content: value };
}

export function mapUpstreamStatus(status: unknown): SmsLifecycle {
  switch (String(status ?? '').trim().toLowerCase()) {
    case 'pending':
      return 'queued';
    case 'scheduled':
      return 'queued';
    case 'sending':
      return 'processing';
    case 'sent':
      return 'sent';
    case 'delivered':
      return 'delivered';
    case 'failed':
      return 'failed';
    case 'expired':
      return 'expired';
    default:
      return 'accepted';
  }
}

/** Coarse notification_outbox.status (existing check constraint) for a lifecycle. */
export function outboxStatusForLifecycle(
  lifecycle: SmsLifecycle
): 'pending' | 'sent' | 'failed' | 'skipped_unconfigured' {
  if (lifecycle === 'sent' || lifecycle === 'delivered') return 'sent';
  if (lifecycle === 'failed' || lifecycle === 'expired') return 'failed';
  if (lifecycle === 'skipped_unconfigured' || lifecycle === 'disabled') {
    return 'skipped_unconfigured';
  }
  return 'pending';
}

const LIFECYCLE_RANK: Record<string, number> = {
  pending: 0,
  accepted: 1,
  queued: 2,
  processing: 3,
  sent: 4,
  delivered: 5,
  failed: 5,
  expired: 5,
  skipped_unconfigured: 0,
  disabled: 0,
};

/** Terminal states are never downgraded by a late/out-of-order webhook. */
export function shouldApplyLifecycle(current: string, next: SmsLifecycle): boolean {
  if (current === next) return false;
  if (['delivered', 'failed', 'expired'].includes(current)) return false;
  return (LIFECYCLE_RANK[next] ?? 0) >= (LIFECYCLE_RANK[current] ?? 0);
}

/** Fixed-window in-process limiter. DB/outbox dedupe remains the durable guard. */
export class SmsRateLimiter {
  private windowStart = 0;
  private count = 0;
  constructor(
    private limitPerMinute: number,
    private now: () => number = Date.now
  ) {}
  tryAcquire(): { ok: true } | { ok: false; retryAfterSeconds: number } {
    const nowMs = this.now();
    if (nowMs - this.windowStart >= 60_000) {
      this.windowStart = nowMs;
      this.count = 0;
    }
    if (this.count >= this.limitPerMinute) {
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, Math.ceil((this.windowStart + 60_000 - nowMs) / 1000)),
      };
    }
    this.count += 1;
    return { ok: true };
  }
}

export class SmsDedupeStore {
  private seen = new Map<string, { result: SmsSendResult; expiresAt: number }>();
  constructor(
    private ttlMs = 24 * 60 * 60 * 1000,
    private now: () => number = Date.now
  ) {}
  get(key: string): SmsSendResult | null {
    const entry = this.seen.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.seen.delete(key);
      return null;
    }
    return entry.result;
  }
  set(key: string, result: SmsSendResult): void {
    this.seen.set(key, { result, expiresAt: this.now() + this.ttlMs });
  }
}

type FetchLike = typeof fetch;

export class HttpSmsProvider implements SmsProvider {
  readonly name = 'httpsms';
  constructor(
    private config: SmsConfig,
    private fetchFn: FetchLike = fetch
  ) {}

  async send(input: {
    to: string;
    from: string;
    content: string;
    requestId: string;
  }): Promise<SmsSendResult> {
    const base: SmsSendResult = {
      status: 'failed',
      provider: this.name,
      requestId: input.requestId,
      recipient: input.to,
      retryable: false,
    };
    let response: Response;
    try {
      response = await this.fetchFn(`${this.config.apiBaseUrl}/v1/messages/send`, {
        method: 'POST',
        headers: {
          'x-api-key': this.config.apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          content: input.content,
          from: input.from,
          to: input.to,
          request_id: input.requestId,
        }),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const message = err instanceof Error ? err.message : 'Network error';
      const timedOut = name === 'TimeoutError' || name === 'AbortError' || /timed?\s*out/i.test(message);
      return {
        ...base,
        // A timeout is ambiguous: upstream may have queued it. The dedupe
        // key (request_id) must be reused, never blindly resent as new.
        status: timedOut ? 'pending' : 'failed',
        error: timedOut
          ? 'httpSMS request timed out; delivery state is unknown and must be reconciled by request_id/webhook.'
          : 'Could not reach the SMS provider (offline or network error).',
        errorCode: timedOut ? 'timeout' : 'network',
        retryable: !timedOut,
      };
    }

    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.status === 200 || response.status === 201 || response.status === 202) {
      const data = (body.data ?? {}) as Record<string, unknown>;
      return {
        ...base,
        status: mapUpstreamStatus(data.status),
        providerMessageId: typeof data.id === 'string' ? data.id : undefined,
        retryable: false,
      };
    }

    const upstreamMessage =
      typeof body.message === 'string'
        ? body.message.slice(0, 200)
        : typeof body.data === 'string'
          ? body.data.slice(0, 200)
          : `httpSMS HTTP ${response.status}`;
    if (response.status === 401 || response.status === 403) {
      return { ...base, error: 'SMS provider rejected the server credentials.', errorCode: 'invalid_credentials' };
    }
    if (response.status === 429) {
      const retryAfter = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
      return {
        ...base,
        error: 'SMS provider rate limit reached.',
        errorCode: 'rate_limited',
        retryable: true,
        retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : undefined,
      };
    }
    if (response.status === 400 || response.status === 422) {
      return { ...base, error: upstreamMessage, errorCode: 'validation' };
    }
    if (response.status >= 500) {
      return { ...base, error: 'SMS provider is unavailable.', errorCode: 'provider_unavailable', retryable: true };
    }
    return { ...base, error: upstreamMessage, errorCode: 'unknown' };
  }
}

export interface SendSmsDeps {
  config?: SmsConfig;
  provider?: SmsProvider;
  fetchFn?: FetchLike;
  rateLimiter?: SmsRateLimiter;
  dedupeStore?: SmsDedupeStore;
}

const sharedDedupe = new SmsDedupeStore();
let sharedLimiter: SmsRateLimiter | null = null;
let sharedLimiterLimit = 0;

export function smsRequestId(idempotencyKey: string): string {
  // Deterministic UUID-shaped request_id so retries reconcile upstream.
  const hex = createHash('sha256').update(idempotencyKey).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function sendSms(input: SmsSendInput, deps: SendSmsDeps = {}): Promise<SmsSendResult> {
  const config = deps.config ?? resolveSmsConfig();
  const requestId = smsRequestId(input.idempotencyKey || randomBytes(8).toString('hex'));

  if (!isSmsConfigured(config)) {
    return {
      status: config.enabled ? 'skipped_unconfigured' : 'disabled',
      provider: config.provider || 'none',
      requestId,
      error: `SMS is off or unconfigured (missing: ${config.missing.join(', ')}).`,
      missing: [...config.missing],
      errorCode: config.enabled ? 'unconfigured' : 'disabled',
      retryable: false,
    };
  }

  const to = normalizeToE164(input.to, config.defaultCountryCode);
  if (!to) {
    return {
      status: 'failed', provider: config.provider, requestId,
      error: 'Recipient phone number is not a valid E.164 number.',
      errorCode: 'invalid_phone', retryable: false,
    };
  }
  const content = validateSmsContent(input.content, config.maxContentLength);
  if (!content.ok) {
    return {
      status: 'failed', provider: config.provider, requestId, recipient: to,
      error: 'error' in content ? content.error : 'Invalid SMS content.', errorCode: 'invalid_content', retryable: false,
    };
  }

  const dedupe = deps.dedupeStore ?? sharedDedupe;
  const prior = dedupe.get(input.idempotencyKey);
  if (prior) return { ...prior, duplicate: true, errorCode: 'duplicate' };

  let limiter = deps.rateLimiter;
  if (!limiter) {
    if (!sharedLimiter || sharedLimiterLimit !== config.rateLimitPerMinute) {
      sharedLimiter = new SmsRateLimiter(config.rateLimitPerMinute);
      sharedLimiterLimit = config.rateLimitPerMinute;
    }
    limiter = sharedLimiter;
  }
  const permit = limiter.tryAcquire();
  if (!permit.ok) {
    return {
      status: 'failed', provider: config.provider, requestId, recipient: to,
      error: 'Local SMS rate limit reached; try again later.',
      errorCode: 'rate_limited', retryable: true,
      retryAfterSeconds: 'retryAfterSeconds' in permit ? permit.retryAfterSeconds : 60,
    };
  }

  const provider = deps.provider ?? new HttpSmsProvider(config, deps.fetchFn);
  const result = await provider.send({
    to,
    from: config.fromNumber,
    content: content.content,
    requestId,
  });
  // Remember accepted/ambiguous outcomes so the same key never double-sends.
  // Plain failures may be retried by the caller with the same key.
  if (result.status !== 'failed' || result.errorCode === 'timeout') {
    dedupe.set(input.idempotencyKey, result);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Webhooks: httpSMS signs with an HS256 JWT (Authorization: Bearer),  */
/* issuer api.httpsms.com, audience = webhook URL, 10-minute expiry.  */
/* There is no HMAC body signature upstream, so the JWT is the auth.  */
/* ------------------------------------------------------------------ */

function b64urlDecode(value: string): Buffer {
  return Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

export function verifyHttpSmsWebhookToken(
  authorizationHeader: string | null,
  signingKey: string,
  options: { expectedAudience?: string; nowMs?: number } = {}
): { ok: true; subject: string } | { ok: false; error: string } {
  if (!signingKey) return { ok: false, error: 'Webhook signing key is not configured.' };
  const match = /^Bearer\s+(.+)$/i.exec(String(authorizationHeader ?? '').trim());
  if (!match) return { ok: false, error: 'Missing Bearer webhook token.' };
  const parts = match[1].split('.');
  if (parts.length !== 3) return { ok: false, error: 'Malformed webhook token.' };
  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(b64urlDecode(parts[0]).toString('utf8'));
    claims = JSON.parse(b64urlDecode(parts[1]).toString('utf8'));
  } catch {
    return { ok: false, error: 'Malformed webhook token.' };
  }
  if (header.alg !== 'HS256') return { ok: false, error: 'Unexpected webhook token algorithm.' };
  const expected = createHmac('sha256', signingKey).update(`${parts[0]}.${parts[1]}`).digest();
  const provided = b64urlDecode(parts[2]);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return { ok: false, error: 'Invalid webhook token signature.' };
  }
  const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
  if (typeof claims.exp === 'number' && claims.exp < nowSec) {
    return { ok: false, error: 'Webhook token has expired.' };
  }
  if (typeof claims.nbf === 'number' && claims.nbf > nowSec + 60) {
    return { ok: false, error: 'Webhook token is not yet valid.' };
  }
  if (claims.iss !== 'api.httpsms.com') {
    return { ok: false, error: 'Unexpected webhook token issuer.' };
  }
  if (options.expectedAudience) {
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!aud.includes(options.expectedAudience)) {
      return { ok: false, error: 'Webhook token audience mismatch.' };
    }
  }
  return { ok: true, subject: String(claims.sub ?? '') };
}

export interface ParsedSmsWebhook {
  eventId: string;
  eventType: string;
  lifecycle: SmsLifecycle | 'received' | 'ignored';
  providerMessageId?: string;
  requestId?: string;
  error?: string;
  timestamp?: string;
}

export function parseHttpSmsWebhook(body: unknown, eventTypeHeader?: string | null): ParsedSmsWebhook {
  const root = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const data = (root.data && typeof root.data === 'object' ? root.data : root) as Record<string, unknown>;
  const eventType = String(root.type ?? eventTypeHeader ?? '').trim();
  const providerMessageId =
    typeof data.id === 'string' ? data.id
    : typeof data.message_id === 'string' ? data.message_id
    : undefined;
  const requestId = typeof data.request_id === 'string' ? data.request_id : undefined;
  const eventId =
    typeof root.id === 'string' && root.id
      ? root.id
      : createHash('sha256')
          .update(`${eventType}:${providerMessageId ?? ''}:${String(data.timestamp ?? '')}`)
          .digest('hex');

  let lifecycle: ParsedSmsWebhook['lifecycle'] = 'ignored';
  if (eventType === 'message.phone.sent') lifecycle = 'sent';
  else if (eventType === 'message.phone.delivered') lifecycle = 'delivered';
  else if (eventType === 'message.send.failed') lifecycle = 'failed';
  else if (eventType === 'message.send.expired') {
    // Non-final expiry means upstream will retry; not a terminal failure.
    lifecycle = data.is_final === false ? 'processing' : 'expired';
  } else if (eventType === 'message.phone.received') lifecycle = 'received';

  return {
    eventId,
    eventType,
    lifecycle,
    providerMessageId,
    requestId,
    error: typeof data.error_message === 'string' ? data.error_message.slice(0, 300) : undefined,
    timestamp: typeof data.timestamp === 'string' ? data.timestamp : undefined,
  };
}

/* ------------------------------------------------------------------ */
/* notification_outbox persistence (existing table, no new table).    */
/* Rich lifecycle lives in payload.smsLifecycle because the existing  */
/* status check only allows pending/sent/failed/skipped_unconfigured. */
/* ------------------------------------------------------------------ */

export interface SmsOutboxClient {
  from(table: string): any;
}

export async function dispatchSmsWithOutbox(
  supabase: SmsOutboxClient,
  input: SmsSendInput & { schoolId: string },
  deps: SendSmsDeps = {}
): Promise<SmsSendResult & { outboxRecorded: boolean; outboxId?: string }> {
  const config = deps.config ?? resolveSmsConfig();
  const dedupeKey = `sms:${input.schoolId}:${input.idempotencyKey}`;
  const outboxId = `ntf_${randomBytes(8).toString('hex')}`;
  const recipient = normalizeToE164(input.to, config.defaultCountryCode) ?? input.to;

  const { error: insertError } = await supabase.from('notification_outbox').insert({
    id: outboxId,
    school_id: input.schoolId,
    dedupe_key: dedupeKey,
    channel: 'sms',
    event_type: input.eventType ?? 'sms.send',
    recipient,
    subject: input.subject ?? 'SMS',
    status: 'pending',
    attempts: 0,
    payload: {
      ...(input.payload ?? {}),
      message: input.content,
      provider: config.provider || 'none',
      requestId: smsRequestId(input.idempotencyKey),
      smsLifecycle: 'pending',
      webhookEventIds: [],
    },
  });

  if (insertError) {
    const code = String((insertError as { code?: string }).code ?? '');
    const message = String((insertError as { message?: string }).message ?? '');
    if (code === '23505' || /duplicate|unique/i.test(message)) {
      const { data: existing } = await supabase
        .from('notification_outbox')
        .select('*')
        .eq('dedupe_key', dedupeKey)
        .maybeSingle();
      const payload = (existing?.payload ?? {}) as Record<string, unknown>;
      return {
        status: (payload.smsLifecycle as SmsLifecycle) ?? 'pending',
        provider: config.provider || 'none',
        providerMessageId: existing?.provider_message_id ?? undefined,
        requestId: smsRequestId(input.idempotencyKey),
        recipient,
        error: 'Duplicate SMS suppressed by idempotency key.',
        missing: [...config.missing],
        errorCode: 'duplicate',
        retryable: false,
        duplicate: true,
        outboxRecorded: Boolean(existing),
        outboxId: existing?.id,
      };
    }
    // Outbox unavailable (e.g. pre-0014 channel constraint): still attempt
    // the gated send only if configured; otherwise report honestly.
    const result = await sendSms(input, deps);
    return { ...result, outboxRecorded: false };
  }

  const result = await sendSms(input, deps);
  await supabase
    .from('notification_outbox')
    .update({
      status: outboxStatusForLifecycle(result.status),
      attempts: result.status === 'disabled' || result.status === 'skipped_unconfigured' ? 0 : 1,
      last_error: result.error ?? null,
      provider_message_id: result.providerMessageId ?? null,
      sent_at: result.status === 'sent' || result.status === 'delivered' ? new Date().toISOString() : null,
      payload: {
        ...(input.payload ?? {}),
        message: input.content,
        provider: result.provider,
        requestId: result.requestId,
        smsLifecycle: result.status,
        errorCode: result.errorCode ?? null,
        webhookEventIds: [],
      },
    })
    .eq('id', outboxId);

  return { ...result, outboxRecorded: true, outboxId };
}

export async function applySmsWebhookToOutbox(
  supabase: SmsOutboxClient,
  event: ParsedSmsWebhook
): Promise<{ ok: boolean; duplicate?: boolean; ignored?: boolean; error?: string }> {
  if (event.lifecycle === 'ignored' || event.lifecycle === 'received') {
    return { ok: true, ignored: true };
  }
  if (!event.providerMessageId) {
    return { ok: false, error: 'Webhook has no provider message id.' };
  }
  const { data: row, error } = await supabase
    .from('notification_outbox')
    .select('*')
    .eq('channel', 'sms')
    .eq('provider_message_id', event.providerMessageId)
    .maybeSingle();
  if (error || !row) return { ok: false, error: 'No SMS outbox row for this provider message.' };

  const payload = { ...((row.payload ?? {}) as Record<string, unknown>) };
  const seen = Array.isArray(payload.webhookEventIds) ? [...(payload.webhookEventIds as string[])] : [];
  if (seen.includes(event.eventId)) return { ok: true, duplicate: true };

  const current = String(payload.smsLifecycle ?? row.status ?? 'pending');
  seen.push(event.eventId);
  payload.webhookEventIds = seen.slice(-50);
  payload.lastWebhookEventType = event.eventType;
  payload.lastWebhookAt = event.timestamp ?? new Date().toISOString();

  if (!shouldApplyLifecycle(current, event.lifecycle)) {
    await supabase.from('notification_outbox').update({ payload }).eq('id', row.id);
    return { ok: true, ignored: true };
  }

  payload.smsLifecycle = event.lifecycle;
  if (event.lifecycle === 'delivered') payload.deliveredAt = payload.lastWebhookAt;
  if (event.lifecycle === 'expired') payload.expiredAt = payload.lastWebhookAt;
  if (event.lifecycle === 'failed') payload.failedAt = payload.lastWebhookAt;

  await supabase
    .from('notification_outbox')
    .update({
      status: outboxStatusForLifecycle(event.lifecycle),
      last_error:
        event.lifecycle === 'failed'
          ? event.error ?? 'SMS failed at the gateway phone.'
          : event.lifecycle === 'expired'
            ? 'SMS expired before the gateway phone could send it.'
            : null,
      sent_at:
        event.lifecycle === 'sent' || event.lifecycle === 'delivered'
          ? (event.timestamp ?? new Date().toISOString())
          : row.sent_at ?? null,
      payload,
    })
    .eq('id', row.id);
  return { ok: true };
}
