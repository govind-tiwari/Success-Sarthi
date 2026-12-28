import { NextResponse } from 'next/server';
import { getServerSupabaseForUat, requireStaffOrAdmin } from '@/lib/server/auth';
import {
  buildAttendanceSessions,
  DEV_TEST_HCE_AID,
  loadSchoolErpCollectionsForNfc,
} from '@/lib/server/nfcAttendance';

export async function GET(request: Request) {
  const tStart = Date.now();
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { searchParams } = new URL(request.url);
  const schoolId = String(
    searchParams.get('schoolId') || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi'
  ).slice(0, 64);

  const authStart = Date.now();
  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  const authMs = Date.now() - authStart;
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  try {
    const state = await loadSchoolErpCollectionsForNfc(supabase, schoolId, { recentLimit: 30 });
    const sessions = buildAttendanceSessions(state.classes, state.cutoffTime, state.sectionsEnabled);
    const defaultReader =
      state.readers.find((r) => r.kind === 'android-phone' && r.approved) ??
      state.readers.find((r) => r.approved) ??
      state.readers[0] ??
      null;

    const totalMs = Date.now() - tStart;
    return NextResponse.json(
      {
        schoolId,
        schoolName: state.schoolName,
        cutoffTime: state.cutoffTime,
        hceAid: DEV_TEST_HCE_AID,
        defaultReaderId: defaultReader?.id ?? '',
        readers: state.readers,
        sessions,
        recentEvents: state.attendance
          .toSorted((a, b) => b.timestampMs - a.timestampMs)
          .slice(0, 30),
      },
      {
        headers: {
          'Server-Timing': `auth;dur=${authMs}, db;dur=${state.dbMs}, total;dur=${totalMs}`,
          'Cache-Control': 'no-store',
        },
      }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load NFC reader configuration.' },
      { status: 500 }
    );
  }
}
