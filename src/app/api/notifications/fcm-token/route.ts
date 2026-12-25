import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, requireStaffOrAdmin } from '@/lib/server/auth';

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    token?: string;
    platform?: string;
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const token = String(body?.token || '').trim();
  if (token.length < 20 || token.length > 4096) {
    return NextResponse.json({ error: 'Invalid FCM push token.' }, { status: 400 });
  }

  const platform = ['web', 'android', 'ios'].includes(String(body?.platform))
    ? String(body?.platform)
    : 'web';

  const { error } = await supabase.from('fcm_tokens').upsert(
    {
      school_id: schoolId,
      user_id: authCheck.user.internalUserId,
      token,
      platform,
      enabled: true,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: 'token' }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
