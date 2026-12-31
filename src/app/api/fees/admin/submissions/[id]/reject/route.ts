import { after, NextResponse } from 'next/server';
import { getAuthorizedSchoolId, getServerSupabaseForUat } from '@/lib/server/auth';
import { getStudentRecordFromErp, requireFeeStaff } from '@/lib/server/fees';
import { notifyPaymentRejected } from '@/lib/server/notificationTriggers';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { supabase, errorResponse } = getServerSupabaseForUat();
  if (errorResponse || !supabase) return errorResponse!;

  const { id: rawId } = await context.params;
  const submissionId = decodeURIComponent(rawId || '').trim();
  if (!submissionId) {
    return NextResponse.json({ error: 'Submission id is required.' }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const schoolId = getAuthorizedSchoolId(
    typeof body.schoolId === 'string' ? body.schoolId : undefined
  );
  const authCheck = await requireFeeStaff(supabase, req, schoolId);
  if (authCheck.errorResponse || !authCheck.user) return authCheck.errorResponse!;

  const reason = String(body.reason || '').trim().slice(0, 500);
  if (!reason) {
    return NextResponse.json({ error: 'Rejection reason is required.' }, { status: 400 });
  }

  const user = authCheck.user;
  const effectiveSchoolId = user.impersonation?.schoolId || schoolId;
  const actorName = user.displayName || user.email || user.role;

  const { data: rpcResult, error: rpcError } = await supabase.rpc('reject_payment_submission', {
    p_school_id: effectiveSchoolId,
    p_submission_id: submissionId,
    p_reason: reason,
    p_actor_id: user.internalUserId,
    p_actor_name: actorName,
    p_actor_role: user.role,
  });

  if (rpcError) {
    const msg = rpcError.message || 'Failed to reject payment submission.';
    const status = /not found/i.test(msg)
      ? 404
      : /already verified|already rejected/i.test(msg)
        ? 409
        : 400;
    return NextResponse.json({ error: msg }, { status });
  }

  const result = (rpcResult || {}) as {
    submissionId: string;
    studentId: string;
    status: string;
    reason: string;
  };

  after(async () => {
    const student = await getStudentRecordFromErp(supabase, effectiveSchoolId, result.studentId).catch(
      () => null
    );
    await notifyPaymentRejected(supabase, {
      schoolId: effectiveSchoolId,
      submissionId: result.submissionId || submissionId,
      studentId: result.studentId,
      studentName: student?.name || result.studentId,
      reason: result.reason || reason,
      actorId: user.internalUserId,
      actorName,
    }).catch(() => {});
  });

  return NextResponse.json(result);
}
