import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, requireOwnerOrExecutive } from '@/lib/server/auth';
import { processPendingFcmOutbox } from '@/lib/server/notifications';

/**
 * Protected retry processor for pending/failed FCM HTTP v1 outbox items.
 * Restricted strictly to Owner and Executive roles.
 */
export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    limit?: number;
  } | null;

  const schoolId = String(
    body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi'
  ).slice(0, 64);

  const authCheck = await requireOwnerOrExecutive(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const parsedLimit = Number(body?.limit ?? 25);
  const safeLimit = Number.isFinite(parsedLimit)
    ? Math.min(100, Math.max(1, Math.floor(parsedLimit)))
    : 25;

  const result = await processPendingFcmOutbox(supabase, schoolId, safeLimit);
  return NextResponse.json(result, {
    status: result.skippedUnconfigured ? 200 : 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
