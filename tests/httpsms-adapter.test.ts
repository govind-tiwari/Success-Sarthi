import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  applySmsWebhookToOutbox,
  dispatchSmsWithOutbox,
  mapUpstreamStatus,
  normalizeToE164,
  outboxStatusForLifecycle,
  parseHttpSmsWebhook,
  resolveSmsConfig,
  sendSms,
  SmsDedupeStore,
  SmsRateLimiter,
  verifyHttpSmsWebhookToken,
  type SmsConfig,
} from '../src/lib/server/sms';

const enabledEnv = {
  SMS_ENABLED: 'true',
  SMS_PROVIDER: 'httpsms',
  HTTPSMS_API_BASE_URL: 'https://api.httpsms.com',
  HTTPSMS_API_KEY: 'test-key-not-a-secret',
  HTTPSMS_FROM_NUMBER: '+919999999999',
  HTTPSMS_WEBHOOK_SIGNING_KEY: 'test-signing-key',
  HTTPSMS_WEBHOOK_URL: 'https://school.example/api/sms/httpsms/webhook',
};

function config(overrides: Record<string, string> = {}): SmsConfig {
  return resolveSmsConfig({ ...enabledEnv, ...overrides });
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

const okFetch = (calls: any[]) => async (url: any, init: any) => {
  calls.push({ url: String(url), init });
  return jsonResponse(202, {
    status: 'success',
    message: 'message added to queue',
    data: { id: 'msg-1', status: 'pending' },
  });
};

test('gate: OFF by default, no fetch, honest disabled status', async () => {
  let fetched = false;
  const result = await sendSms(
    { to: '9876543210', content: 'Fee due', idempotencyKey: 'k-off' },
    {
      config: resolveSmsConfig({}),
      fetchFn: (async () => { fetched = true; throw new Error('must not fetch'); }) as any,
    }
  );
  assert.equal(result.status, 'disabled');
  assert.equal(fetched, false);
});

test('gate: enabled but missing credentials is skipped_unconfigured', async () => {
  const result = await sendSms(
    { to: '9876543210', content: 'Fee due', idempotencyKey: 'k-unconf' },
    { config: resolveSmsConfig({ SMS_ENABLED: 'true', SMS_PROVIDER: 'httpsms' }) }
  );
  assert.equal(result.status, 'skipped_unconfigured');
  assert.match(result.error ?? '', /HTTPSMS_API_KEY/);
});

test('E.164 normalization: Indian forms accepted, junk rejected', () => {
  assert.equal(normalizeToE164('9876543210'), '+919876543210');
  assert.equal(normalizeToE164('098765 43210'), '+919876543210');
  assert.equal(normalizeToE164('+91-98765-43210'), '+919876543210');
  assert.equal(normalizeToE164('919876543210'), '+919876543210');
  assert.equal(normalizeToE164('12345'), null);
  assert.equal(normalizeToE164('+911234567890'), null);
  assert.equal(normalizeToE164('abcdefghij'), null);
  assert.equal(normalizeToE164(''), null);
});

test('success: 202 pending is queued, never sent/delivered; x-api-key server header', async () => {
  const calls: any[] = [];
  const result = await sendSms(
    { to: '9876543210', content: 'Fee due tomorrow', idempotencyKey: 'k-ok' },
    { config: config(), fetchFn: okFetch(calls) as any, dedupeStore: new SmsDedupeStore(), rateLimiter: new SmsRateLimiter(10) }
  );
  assert.equal(result.status, 'queued');
  assert.equal(result.providerMessageId, 'msg-1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.httpsms.com/v1/messages/send');
  assert.equal(calls[0].init.headers['x-api-key'], 'test-key-not-a-secret');
  const sentBody = JSON.parse(calls[0].init.body);
  assert.equal(sentBody.from, '+919999999999');
  assert.equal(sentBody.to, '+919876543210');
  assert.ok(sentBody.request_id);
});

test('invalid phone and empty content fail before any fetch', async () => {
  let fetched = false;
  const fetchFn = (async () => { fetched = true; throw new Error('no'); }) as any;
  const bad = await sendSms(
    { to: '123', content: 'hi', idempotencyKey: 'k-bad-phone' },
    { config: config(), fetchFn }
  );
  assert.equal(bad.errorCode, 'invalid_phone');
  const empty = await sendSms(
    { to: '9876543210', content: '   ', idempotencyKey: 'k-empty' },
    { config: config(), fetchFn }
  );
  assert.equal(empty.errorCode, 'invalid_content');
  assert.equal(fetched, false);
});

test('invalid key (401) maps to invalid_credentials, not retryable', async () => {
  const result = await sendSms(
    { to: '9876543210', content: 'hi', idempotencyKey: 'k-401' },
    {
      config: config(),
      fetchFn: (async () => jsonResponse(401, { status: 'error', message: 'unauthorized' })) as any,
      dedupeStore: new SmsDedupeStore(), rateLimiter: new SmsRateLimiter(10),
    }
  );
  assert.equal(result.status, 'failed');
  assert.equal(result.errorCode, 'invalid_credentials');
  assert.equal(result.retryable, false);
});

test('offline/network failure maps to network, retryable', async () => {
  const result = await sendSms(
    { to: '9876543210', content: 'hi', idempotencyKey: 'k-offline' },
    {
      config: config(),
      fetchFn: (async () => { throw new TypeError('fetch failed'); }) as any,
      dedupeStore: new SmsDedupeStore(), rateLimiter: new SmsRateLimiter(10),
    }
  );
  assert.equal(result.errorCode, 'network');
  assert.equal(result.retryable, true);
});

test('timeout is ambiguous pending, not failed, and deduped', async () => {
  const dedupe = new SmsDedupeStore();
  let calls = 0;
  const fetchFn = (async () => {
    calls += 1;
    const err = new Error('The operation timed out');
    err.name = 'TimeoutError';
    throw err;
  }) as any;
  const first = await sendSms(
    { to: '9876543210', content: 'hi', idempotencyKey: 'k-timeout' },
    { config: config(), fetchFn, dedupeStore: dedupe, rateLimiter: new SmsRateLimiter(10) }
  );
  assert.equal(first.status, 'pending');
  assert.equal(first.errorCode, 'timeout');
  const second = await sendSms(
    { to: '9876543210', content: 'hi', idempotencyKey: 'k-timeout' },
    { config: config(), fetchFn, dedupeStore: dedupe, rateLimiter: new SmsRateLimiter(10) }
  );
  assert.equal(second.duplicate, true);
  assert.equal(calls, 1);
});

test('provider 429 and local rate limit both map to rate_limited', async () => {
  const upstream = await sendSms(
    { to: '9876543210', content: 'hi', idempotencyKey: 'k-429' },
    {
      config: config(),
      fetchFn: (async () => jsonResponse(429, { message: 'slow down' }, { 'Retry-After': '30' })) as any,
      dedupeStore: new SmsDedupeStore(), rateLimiter: new SmsRateLimiter(10),
    }
  );
  assert.equal(upstream.errorCode, 'rate_limited');
  assert.equal(upstream.retryAfterSeconds, 30);

  const limiter = new SmsRateLimiter(1);
  const calls: any[] = [];
  const deps = { config: config(), fetchFn: okFetch(calls) as any, dedupeStore: new SmsDedupeStore(), rateLimiter: limiter };
  await sendSms({ to: '9876543210', content: 'one', idempotencyKey: 'k-rl-1' }, deps);
  const second = await sendSms({ to: '9876543211', content: 'two', idempotencyKey: 'k-rl-2' }, deps);
  assert.equal(second.errorCode, 'rate_limited');
  assert.equal(calls.length, 1);
});

test('duplicate idempotency key sends once', async () => {
  const calls: any[] = [];
  const deps = { config: config(), fetchFn: okFetch(calls) as any, dedupeStore: new SmsDedupeStore(), rateLimiter: new SmsRateLimiter(10) };
  const first = await sendSms({ to: '9876543210', content: 'hi', idempotencyKey: 'k-dup' }, deps);
  const second = await sendSms({ to: '9876543210', content: 'hi', idempotencyKey: 'k-dup' }, deps);
  assert.equal(first.status, 'queued');
  assert.equal(second.duplicate, true);
  assert.equal(calls.length, 1);
});

test('lifecycle mapping incl. expiry; outbox coarse status', () => {
  assert.equal(mapUpstreamStatus('pending'), 'queued');
  assert.equal(mapUpstreamStatus('sending'), 'processing');
  assert.equal(mapUpstreamStatus('sent'), 'sent');
  assert.equal(mapUpstreamStatus('delivered'), 'delivered');
  assert.equal(mapUpstreamStatus('failed'), 'failed');
  assert.equal(mapUpstreamStatus('expired'), 'expired');
  assert.equal(outboxStatusForLifecycle('queued'), 'pending');
  assert.equal(outboxStatusForLifecycle('delivered'), 'sent');
  assert.equal(outboxStatusForLifecycle('expired'), 'failed');
});

/* Minimal fake notification_outbox */
function fakeDb() {
  const rows: any[] = [];
  const client = {
    rows,
    from() {
      let filters: Array<(r: any) => boolean> = [];
      let op = 'select';
      let patch: any = null;
      const query: any = {
        insert(row: any) {
          if (rows.some((r) => r.dedupe_key === row.dedupe_key)) {
            return Promise.resolve({ error: { code: '23505', message: 'duplicate key' } });
          }
          rows.push({ ...row });
          return Promise.resolve({ error: null });
        },
        select() { return query; },
        update(p: any) { op = 'update'; patch = p; return query; },
        eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return query; },
        maybeSingle() {
          const row = rows.find((r) => filters.every((f) => f(r)));
          return Promise.resolve({ data: row ?? null, error: null });
        },
        then(resolve: any) {
          if (op === 'update') {
            for (const row of rows.filter((r) => filters.every((f) => f(r)))) Object.assign(row, patch);
          }
          resolve({ error: null });
        },
      };
      return query;
    },
  };
  return client;
}

test('outbox dispatch: queued row, duplicate suppressed by dedupe_key', async () => {
  const db = fakeDb();
  const calls: any[] = [];
  const deps = { config: config(), fetchFn: okFetch(calls) as any, dedupeStore: new SmsDedupeStore(), rateLimiter: new SmsRateLimiter(10) };
  const input = {
    schoolId: 'success-sarthi', to: '9876543210', content: 'Fee due',
    idempotencyKey: 'fee:1', eventType: 'billing.payment_reminder_sms',
  };
  const first = await dispatchSmsWithOutbox(db as any, input, deps);
  assert.equal(first.status, 'queued');
  assert.equal(db.rows.length, 1);
  assert.equal(db.rows[0].status, 'pending');
  assert.equal(db.rows[0].payload.smsLifecycle, 'queued');
  assert.equal(db.rows[0].provider_message_id, 'msg-1');

  const second = await dispatchSmsWithOutbox(db as any, input, deps);
  assert.equal(second.duplicate, true);
  assert.equal(db.rows.length, 1);
  assert.equal(calls.length, 1);
});

test('webhook JWT: valid HS256 accepted, wrong key/expired rejected', () => {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const make = (key: string, exp: number) => {
    const head = b64({ alg: 'HS256', typ: 'JWT' });
    const body = b64({
      aud: ['https://school.example/api/sms/httpsms/webhook'],
      exp, iat: now, iss: 'api.httpsms.com', nbf: now - 600, sub: 'user-1',
    });
    const sig = createHmac('sha256', key).update(`${head}.${body}`).digest('base64url');
    return `Bearer ${head}.${body}.${sig}`;
  };
  const opts = { expectedAudience: 'https://school.example/api/sms/httpsms/webhook' };
  assert.equal(verifyHttpSmsWebhookToken(make('test-signing-key', now + 600), 'test-signing-key', opts).ok, true);
  assert.equal(verifyHttpSmsWebhookToken(make('wrong', now + 600), 'test-signing-key', opts).ok, false);
  assert.equal(verifyHttpSmsWebhookToken(make('test-signing-key', now - 10), 'test-signing-key', opts).ok, false);
  assert.equal(verifyHttpSmsWebhookToken(null, 'test-signing-key', opts).ok, false);
});

test('delivered webhook updates outbox; replay deduped; terminal not downgraded', async () => {
  const db = fakeDb();
  db.rows.push({
    id: 'ntf_1', school_id: 'success-sarthi', channel: 'sms',
    provider_message_id: 'msg-1', status: 'pending', sent_at: null,
    payload: { smsLifecycle: 'queued', webhookEventIds: [] },
  });
  const delivered = parseHttpSmsWebhook({
    id: 'evt-1', type: 'message.phone.delivered',
    data: { id: 'msg-1', request_id: 'r1', timestamp: '2027-01-02T00:00:00Z' },
  });
  assert.equal(delivered.lifecycle, 'delivered');
  assert.equal((await applySmsWebhookToOutbox(db as any, delivered)).ok, true);
  assert.equal(db.rows[0].status, 'sent');
  assert.equal(db.rows[0].payload.smsLifecycle, 'delivered');

  const replay = await applySmsWebhookToOutbox(db as any, delivered);
  assert.equal(replay.duplicate, true);

  const lateFailed = parseHttpSmsWebhook({
    id: 'evt-2', type: 'message.send.failed',
    data: { id: 'msg-1', error_message: 'late failure' },
  });
  await applySmsWebhookToOutbox(db as any, lateFailed);
  assert.equal(db.rows[0].payload.smsLifecycle, 'delivered');
});

test('failed and expired webhooks map to failed outbox with lifecycle kept', async () => {
  for (const [type, lifecycle, data] of [
    ['message.send.failed', 'failed', { id: 'msg-9', error_message: 'no signal' }],
    ['message.send.expired', 'expired', { message_id: 'msg-9', is_final: true }],
  ] as const) {
    const db = fakeDb();
    db.rows.push({
      id: 'ntf_9', channel: 'sms', provider_message_id: 'msg-9',
      status: 'pending', sent_at: null,
      payload: { smsLifecycle: 'queued', webhookEventIds: [] },
    });
    const event = parseHttpSmsWebhook({ id: `evt-${lifecycle}`, type, data });
    assert.equal(event.lifecycle, lifecycle);
    await applySmsWebhookToOutbox(db as any, event);
    assert.equal(db.rows[0].status, 'failed');
    assert.equal(db.rows[0].payload.smsLifecycle, lifecycle);
    assert.ok(db.rows[0].last_error);
  }
  // Non-final expiry = upstream retrying, not terminal.
  const retrying = parseHttpSmsWebhook({
    id: 'evt-r', type: 'message.send.expired',
    data: { message_id: 'msg-9', is_final: false },
  });
  assert.equal(retrying.lifecycle, 'processing');
});
