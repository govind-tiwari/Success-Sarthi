import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, recordAccountAudit, requireAdmin } from '@/lib/server/auth';
import { retryNotificationById } from '@/lib/server/notifications';

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    notificationId?: string;
  } | null;

  const schoolId = String(body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi').slice(0, 64);
  const authCheck = await requireAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const notificationId = String(body?.notificationId || '').trim();
  if (!notificationId) {
    return NextResponse.json({ error: 'notificationId is required.' }, { status: 400 });
  }

  const result = await retryNotificationById(supabase, notificationId, schoolId);

  await recordAccountAudit(supabase, {
    schoolId,
    actorUid: authCheck.user.internalUserId,
    actorEmail: authCheck.user.email,
    targetUid: notificationId,
    action: 'admin_action',
    newValue: { action: 'retry_notification', status: result.status },
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
