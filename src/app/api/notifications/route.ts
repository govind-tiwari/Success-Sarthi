import { NextResponse } from 'next/server';
import { getServerSupabaseForUat } from '@/lib/server/auth';
import { requireNotificationActor } from '@/lib/server/notificationAuth';
import {
  listInAppNotifications,
  markAllInAppNotificationsRead,
} from '@/lib/server/notifications';

/**
 * GET /api/notifications
 * Returns paginated persistent notification history + unreadCount scoped strictly
 * to the authenticated staff or student/parent recipient.
 */
export async function GET(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const schoolId = searchParams.get('schoolId') || undefined;
  const { actor, errorResponse: authError } = await requireNotificationActor(
    supabase,
    request,
    schoolId
  );
  if (authError || !actor) return authError!;

  const limit = Number(searchParams.get('limit') || 20);
  const offset = Number(searchParams.get('offset') || 0);
  const category = searchParams.get('category');
  const unreadOnly = searchParams.get('unreadOnly') === 'true';

  const result = await listInAppNotifications(supabase, {
    schoolId: actor.schoolId,
    recipientType: actor.ownerType,
    recipientId: actor.ownerId,
    limit: Number.isFinite(limit) ? limit : 20,
    offset: Number.isFinite(offset) ? offset : 0,
    category,
    unreadOnly,
  });

  if ('warning' in result && result.warning) {
    return NextResponse.json(
      { error: String(result.warning) },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(result, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * PATCH /api/notifications
 * Marks a single notification or all notifications as read for the signed-in recipient.
 */
export async function PATCH(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    notificationId?: string;
    markAllRead?: boolean;
  } | null;

  const { actor, errorResponse: authError } = await requireNotificationActor(
    supabase,
    request,
    body?.schoolId
  );
  if (authError || !actor) return authError!;

  if (body?.markAllRead) {
    const res = await markAllInAppNotificationsRead(supabase, {
      schoolId: actor.schoolId,
      recipientType: actor.ownerType,
      recipientId: actor.ownerId,
    });
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: 500 });
    return NextResponse.json({ ok: true, markAllRead: true });
  }

  const notificationId = String(body?.notificationId || '').trim();
  if (!notificationId) {
    return NextResponse.json(
      { error: 'Either notificationId or markAllRead=true is required.' },
      { status: 400 }
    );
  }

  const { data: updatedRows, error: updateErr } = await supabase
    .from('in_app_notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('school_id', actor.schoolId)
    .eq('id', notificationId)
    .eq('recipient_type', actor.ownerType)
    .eq('recipient_id', actor.ownerId)
    .select('id');

  if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 });
  if (!updatedRows || updatedRows.length === 0) {
    return NextResponse.json({ error: 'Notification not found.' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, notificationId });
}
