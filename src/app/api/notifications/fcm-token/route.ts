import { NextResponse } from 'next/server';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import { requireNotificationActor } from '@/lib/server/notificationAuth';

/**
 * Registers or refreshes an FCM push token for ANY authenticated user
 * (Owner, Executive, Staff, Teacher, Parent, OR Student Portal session).
 */
export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    token?: string;
    platform?: string;
    deviceId?: string;
    appVersion?: string;
  } | null;

  const { actor, errorResponse: authError } = await requireNotificationActor(
    supabase,
    request,
    body?.schoolId
  );
  if (authError || !actor) return authError!;

  const token = String(body?.token || '').trim();
  if (token.length < 20 || token.length > 4096) {
    return NextResponse.json({ error: 'Invalid FCM push token.' }, { status: 400 });
  }

  const platform = ['web', 'android', 'ios'].includes(String(body?.platform))
    ? String(body?.platform)
    : 'web';
  const deviceId = body?.deviceId ? String(body.deviceId).trim().slice(0, 128) : null;
  const appVersion = body?.appVersion ? String(body.appVersion).trim().slice(0, 48) : null;
  const nowIso = new Date().toISOString();

  // Bind token cleanly to the current authenticated owner (supports account switching on shared devices)
  const { error } = await supabase.from('fcm_tokens').upsert(
    {
      school_id: actor.schoolId,
      user_id: actor.ownerId,
      owner_type: actor.ownerType,
      owner_id: actor.ownerId,
      token,
      platform,
      device_id: deviceId,
      app_version: appVersion,
      enabled: true,
      invalidated_at: null,
      last_seen_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: 'token' }
  );

  if (error) {
    // Graceful fallback if migration 0007 hasn't run yet for staff tokens
    if (actor.ownerType === 'staff' && /column .* does not exist/i.test(error.message || '')) {
      const legacy = await supabase.from('fcm_tokens').upsert(
        {
          school_id: actor.schoolId,
          user_id: actor.ownerId,
          token,
          platform,
          enabled: true,
          last_seen_at: nowIso,
        },
        { onConflict: 'token' }
      );
      if (!legacy.error) {
        return NextResponse.json({ ok: true, ownerType: actor.ownerType, legacySchema: true });
      }
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    ownerType: actor.ownerType,
    platform,
  });
}

/**
 * Unregisters/disables an FCM token on sign-out or account switch.
 * Enforces ownership so one user cannot disable another user's device token.
 */
export async function DELETE(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    token?: string;
  } | null;

  const { searchParams } = new URL(request.url);
  const schoolId = body?.schoolId || searchParams.get('schoolId') || undefined;
  const token = String(body?.token || searchParams.get('token') || '').trim();

  const { actor, errorResponse: authError } = await requireNotificationActor(
    supabase,
    request,
    schoolId
  );
  if (authError || !actor) return authError!;

  if (token.length < 20) {
    return NextResponse.json({ error: 'Valid FCM token is required.' }, { status: 400 });
  }

  const { error } = await supabase
    .from('fcm_tokens')
    .update({ enabled: false, invalidated_at: new Date().toISOString() })
    .eq('school_id', actor.schoolId)
    .eq('token', token)
    .eq('owner_type', actor.ownerType)
    .eq('owner_id', actor.ownerId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
