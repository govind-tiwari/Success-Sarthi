import { NextResponse } from 'next/server';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import {
  applySmsWebhookToOutbox,
  parseHttpSmsWebhook,
  resolveSmsConfig,
  verifyHttpSmsWebhookToken,
} from '@/lib/server/sms';

/**
 * httpSMS delivery webhook. Fail-closed: until SMS is enabled and a
 * signing key is configured server-side, every call is rejected.
 * httpSMS authenticates webhooks with an HS256 JWT in
 * `Authorization: Bearer ...` (signed with the webhook signing key);
 * there is no HMAC body signature upstream.
 */
export async function POST(req: Request) {
  const config = resolveSmsConfig();
  if (!config.enabled || config.provider !== 'httpsms' || !config.webhookSigningKey) {
    return NextResponse.json(
      { error: 'SMS webhook is not enabled on this server.' },
      { status: 503 }
    );
  }

  const verified = verifyHttpSmsWebhookToken(
    req.headers.get('authorization'),
    config.webhookSigningKey,
    { expectedAudience: config.webhookUrl || undefined }
  );
  if (!verified.ok) {
    return NextResponse.json({ error: 'error' in verified ? verified.error : 'Invalid webhook token.' }, { status: 401 });
  }

  const raw = await req.text();
  if (raw.length > 64_000) {
    return NextResponse.json({ error: 'Webhook payload too large.' }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON webhook payload.' }, { status: 400 });
  }

  const event = parseHttpSmsWebhook(body, req.headers.get('x-event-type'));
  if (event.lifecycle === 'ignored' || event.lifecycle === 'received') {
    // Inbound SMS / heartbeat events are acknowledged, not stored here.
    return NextResponse.json({ ok: true, ignored: true, eventType: event.eventType });
  }

  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const applied = await applySmsWebhookToOutbox(supabase, event);
  if (!applied.ok) {
    // 200 so upstream does not retry-storm for an unknown message id;
    // the mismatch is visible in the response body for operators.
    return NextResponse.json({ ok: false, error: applied.error }, { status: 200 });
  }
  return NextResponse.json({
    ok: true,
    duplicate: Boolean(applied.duplicate),
    ignored: Boolean(applied.ignored),
    lifecycle: event.lifecycle,
  });
}
