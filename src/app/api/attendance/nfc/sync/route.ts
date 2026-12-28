import { NextResponse } from 'next/server';
import { canWriteCollection } from '@/lib/auth/permissions';
import { toIstDateKey } from '@/lib/erpHelpers';
import { getServerSupabaseForUat, requireStaffOrAdmin } from '@/lib/server/auth';
import {
  loadSchoolErpCollectionsForNfc,
  processNfcAttendanceTap,
  type NfcTapInput,
  type NfcTapResponse,
} from '@/lib/server/nfcAttendance';

export async function POST(request: Request) {
  const tStart = Date.now();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as {
    schoolId?: string;
    events?: NfcTapInput[];
  } | null;

  const schoolId = String(
    body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi'
  ).slice(0, 64);

  const authStart = Date.now();
  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  const authMs = Date.now() - authStart;
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  if (!canWriteCollection(authCheck.user.role, authCheck.user.approvalStatus, 'attendance')) {
    return NextResponse.json(
      { error: `Your role (${authCheck.user.role}) is not authorized to synchronize attendance.` },
      { status: 403 }
    );
  }

  if (!Array.isArray(body?.events) || body.events.length === 0) {
    return NextResponse.json({ ok: true, results: [] as NfcTapResponse[] });
  }
  if (body.events.length > 100) {
    return NextResponse.json({ error: 'Cannot sync more than 100 events in a single batch.' }, { status: 400 });
  }
  const events = body.events;

  try {
    const dateKeys = events.map((evt) => {
      const parsed = evt.timestamp ? Date.parse(evt.timestamp) : NaN;
      return toIstDateKey(Number.isFinite(parsed) ? parsed : Date.now());
    });
    const preloaded = await loadSchoolErpCollectionsForNfc(supabase, schoolId, { dateKeys });
    const results: NfcTapResponse[] = [];
    for (const evt of events) {
      const processed = await processNfcAttendanceTap({
        supabase,
        schoolId,
        input: { ...evt, fromOfflineSync: true },
        actorUid: authCheck.user.internalUserId,
        actorName: authCheck.user.displayName || authCheck.user.email || 'Staff',
        actorRole: authCheck.user.role,
        preloaded,
      });
      results.push(processed.body);
    }

    const totalMs = Date.now() - tStart;
    return NextResponse.json(
      {
        ok: true,
        syncedCount: results.filter((r) => r.success || r.idempotentReplay).length,
        results,
      },
      {
        headers: {
          'Server-Timing': `auth;dur=${authMs}, db;dur=${preloaded.dbMs}, total;dur=${totalMs}`,
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Offline synchronization failed.' },
      { status: 500 }
    );
  }
}
