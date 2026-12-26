import { NextResponse } from 'next/server';
import { canWriteCollection } from '@/lib/auth/permissions';
import { getServerSupabaseForUat, requireStaffOrAdmin } from '@/lib/server/auth';
import { processNfcAttendanceTap, type NfcTapInput } from '@/lib/server/nfcAttendance';

export async function POST(request: Request) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const body = (await request.json().catch(() => null)) as (NfcTapInput & { schoolId?: string }) | null;
  const schoolId = String(
    body?.schoolId || process.env.NEXT_PUBLIC_SCHOOL_ID || 'success-sarthi'
  ).slice(0, 64);

  const authCheck = await requireStaffOrAdmin(supabase, request, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  if (!canWriteCollection(authCheck.user.role, authCheck.user.approvalStatus, 'attendance')) {
    return NextResponse.json(
      { error: `Your role (${authCheck.user.role}) is not authorized to record attendance.` },
      { status: 403 }
    );
  }

  if (!body) {
    return NextResponse.json({ error: 'Invalid NFC tap payload.' }, { status: 400 });
  }

  try {
    const result = await processNfcAttendanceTap({
      supabase,
      schoolId,
      input: body,
      actorUid: authCheck.user.internalUserId,
      actorName: authCheck.user.displayName || authCheck.user.email || 'Staff',
      actorRole: authCheck.user.role,
    });
    return NextResponse.json(result.body, { status: result.httpStatus });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        status: 'INVALID_CARD',
        message: err instanceof Error ? err.message : 'Failed to process attendance tap.',
      },
      { status: 500 }
    );
  }
}
